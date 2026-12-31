using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

public enum CreateFromTemplateStatus
{
    Created,
    Existing,
    Unauthenticated,
    NotFound,
}

public sealed record CreateFromTemplateResult(CreateFromTemplateStatus Status, CreateRoadmapResponse? Roadmap)
{
    public static CreateFromTemplateResult Created(CreateRoadmapResponse roadmap) => new(CreateFromTemplateStatus.Created, roadmap);

    public static CreateFromTemplateResult Existing(CreateRoadmapResponse roadmap) => new(CreateFromTemplateStatus.Existing, roadmap);

    public static CreateFromTemplateResult Unauthenticated() => new(CreateFromTemplateStatus.Unauthenticated, null);

    public static CreateFromTemplateResult NotFound() => new(CreateFromTemplateStatus.NotFound, null);
}

/// <summary>Đọc danh sách mẫu theo ngôn ngữ tài khoản và tạo lộ trình riêng trong một transaction (FR-16, BR-48).</summary>
public sealed class RoadmapTemplateService(
    LearnOpsDbContext db,
    RoadmapTemplateCatalog catalog,
    IActivityLog activityLog,
    TimeProvider time)
{
    public async Task<RoadmapTemplateListResponse?> ListAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var language = await GetUserLanguageAsync(userId, cancellationToken);
        return language is null ? null : new RoadmapTemplateListResponse(catalog.GetAll(language.Value));
    }

    /// <summary>Đọc một bài của khóa mẫu để xem thử, không ghi gì vào DB (FR-18).</summary>
    public async Task<RoadmapTemplateLessonResponse?> GetLessonAsync(
        Guid userId, string templateId, int number, CancellationToken cancellationToken = default)
    {
        var language = await GetUserLanguageAsync(userId, cancellationToken) ?? UiLanguage.Vi;
        if (!catalog.TryGet(language, templateId, out var template) || template is null)
        {
            return null;
        }

        var lesson = template.Weeks
            .SelectMany((week, index) => week.Items.Select(item => (Week: week, WeekPosition: index + 1, Item: item)))
            .ElementAtOrDefault(number - 1);
        return lesson.Item is null
            ? null
            : new RoadmapTemplateLessonResponse(
                template.Id, template.Title, number, template.ItemCount, lesson.WeekPosition, lesson.Week.Name,
                lesson.Item.Title, lesson.Item.DescriptionMd, lesson.Item.ResourceUrl);
    }

    /// <summary>Lên tàu: khóa đã có lộ trình thì trả lộ trình đó, chưa có mới tạo (BR-56).</summary>
    public async Task<CreateFromTemplateResult> CreateFromTemplateAsync(
        Guid userId, string normalizedTemplateId, CancellationToken cancellationToken = default)
    {
        var language = await GetUserLanguageAsync(userId, cancellationToken);
        if (language is null)
        {
            return CreateFromTemplateResult.Unauthenticated();
        }

        if (!catalog.TryGet(language.Value, normalizedTemplateId, out var template) || template is null)
        {
            return CreateFromTemplateResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        await LockCourseAsync(userId, template.Id, cancellationToken);

        while (await FindLatestAsync(userId, template.Id, cancellationToken) is { } existing)
        {
            // Dòng vừa bị cho vào thùng rác giữa lúc đọc và lúc khóa thì tìm lại.
            if (await db.LockRoadmapAsync(userId, existing.Id, cancellationToken) is not { } locked)
            {
                continue;
            }

            if (locked.PausedAt is not null)
            {
                await SetPausedAsync(userId, existing.Id, locked.PausedAt, pausedAt: null, cancellationToken);
            }

            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
            return CreateFromTemplateResult.Existing(existing);
        }

        var created = await AddRoadmapAsync(userId, template, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return CreateFromTemplateResult.Created(created);
    }

    /// <summary>
    /// Tạo lộ trình mới từ 0% cùng khóa mẫu và tạm dừng lộ trình cũ trong một transaction (BR-56).
    /// NotFound: không có lộ trình, lộ trình tự tạo, hoặc mẫu không còn.
    /// </summary>
    public async Task<CreateFromTemplateResult> RestartAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        var language = await GetUserLanguageAsync(userId, cancellationToken);
        if (language is null)
        {
            return CreateFromTemplateResult.Unauthenticated();
        }

        // Mã mẫu không bao giờ đổi nên đọc trước khi khóa được; khóa khóa học trước, dòng lộ trình sau, giống lúc lên tàu.
        var templateId = await db.Roadmaps.AsNoTracking()
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .Select(r => r.TemplateId)
            .FirstOrDefaultAsync(cancellationToken);
        if (templateId is null || !catalog.TryGet(language.Value, templateId, out var template) || template is null)
        {
            return CreateFromTemplateResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        await LockCourseAsync(userId, templateId, cancellationToken);
        if (await db.LockRoadmapAsync(userId, roadmapId, cancellationToken) is not { } old)
        {
            return CreateFromTemplateResult.NotFound();
        }

        if (old.PausedAt is null)
        {
            await SetPausedAsync(userId, roadmapId, before: null, time.GetUtcNow(), cancellationToken);
        }
        else if (await FindLatestAsync(userId, templateId, cancellationToken, onlyActive: true) is { } running)
        {
            // Bấm hai lần: lần đầu đã tạm dừng bản cũ và tạo bản mới, lần sau trả đúng bản đó.
            return CreateFromTemplateResult.Existing(running);
        }

        var created = await AddRoadmapAsync(userId, template, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return CreateFromTemplateResult.Created(created);
    }

    // Hai yêu cầu cùng lúc cho một khóa phải xếp hàng, kể cả khi chưa có dòng nào để khóa.
    private Task<int> LockCourseAsync(Guid userId, string templateId, CancellationToken cancellationToken)
    {
        var key = $"course:{userId}:{templateId}";
        return db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }

    // Đang học trước, tạm dừng sau; cùng loại thì bản sửa gần nhất.
    private Task<CreateRoadmapResponse?> FindLatestAsync(
        Guid userId, string templateId, CancellationToken cancellationToken, bool onlyActive = false) =>
        db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId && r.TemplateId == templateId && (!onlyActive || r.PausedAt == null))
            .OrderBy(r => r.PausedAt != null)
            .ThenByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new CreateRoadmapResponse(r.Id, r.Title, r.StructureVersion, r.CreatedAt))
            .FirstOrDefaultAsync(cancellationToken);

    private async Task SetPausedAsync(
        Guid userId, Guid roadmapId, DateTimeOffset? before, DateTimeOffset? pausedAt, CancellationToken cancellationToken)
    {
        await db.SetRoadmapPausedAtAsync(userId, roadmapId, pausedAt, cancellationToken);
        activityLog.RecordPause(userId, roadmapId, before, pausedAt, time.GetUtcNow());
    }

    private async Task<CreateRoadmapResponse> AddRoadmapAsync(
        Guid userId, RoadmapTemplateResponse template, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = template.Title,
            TemplateId = template.Id,
            StructureVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Roadmaps.Add(roadmap);

        var weeks = new List<(Week Entity, RoadmapTemplateWeekResponse Template)>(template.Weeks.Count);
        for (var wIndex = 0; wIndex < template.Weeks.Count; wIndex++)
        {
            var templateWeek = template.Weeks[wIndex];
            var week = new Week
            {
                RoadmapId = roadmap.Id,
                UserId = userId,
                Position = wIndex + 1,
                Name = templateWeek.Name,
                RowVersion = 0,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.Weeks.Add(week);
            weeks.Add((week, templateWeek));
        }

        // Lưu lộ trình và tuần trước để khóa ngoại ghép từ items hợp lệ; cả hai bước vẫn nằm chung transaction.
        await db.SaveChangesAsync(cancellationToken);

        foreach (var (week, templateWeek) in weeks)
        {
            var templateItems = templateWeek.Items;
            var itemIds = new List<Guid>(templateItems.Count);
            for (var iIndex = 0; iIndex < templateItems.Count; iIndex++)
            {
                var templateItem = templateItems[iIndex];
                var item = new Item
                {
                    WeekId = week.Id,
                    RoadmapId = roadmap.Id,
                    UserId = userId,
                    Position = iIndex + 1,
                    Title = templateItem.Title,
                    DescriptionMd = templateItem.DescriptionMd,
                    ResourceUrl = templateItem.ResourceUrl,
                    PlayKey = templateItem.PlayKey,
                    Status = ItemStatus.Todo,
                    CompletedAt = null,
                    RowVersion = 0,
                    CreatedAt = now,
                    UpdatedAt = now,
                };
                db.Items.Add(item);
                itemIds.Add(item.Id);
            }

            if (templateWeek.Homework is { } homework)
            {
                AddHomework(week, homework, itemIds, now);
            }
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmap.Id,
            ActivityAction.Created,
            RoadmapId: roadmap.Id,
            Before: null,
            After: new RoadmapFromTemplateSnapshot(template.Title, template.Id, template.WeekCount, template.ItemCount),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        return new CreateRoadmapResponse(roadmap.Id, roadmap.Title, roadmap.StructureVersion, roadmap.CreatedAt);
    }

    /// <summary>
    /// Cập nhật bài giảng, link tham khảo và mã màn chơi từ khóa mẫu mới nhất cho lộ trình đang học.
    /// Giữ nguyên toàn bộ trạng thái hoàn thành, ghi chú, lỗi, bài tập và lịch sử lượt chơi.
    /// </summary>
    public async Task<SyncRoadmapContentResponse?> SyncContentAsync(
        Guid userId,
        Guid roadmapId,
        CancellationToken cancellationToken = default)
    {
        var language = await GetUserLanguageAsync(userId, cancellationToken) ?? UiLanguage.Vi;
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var locked = await db.LockRoadmapAsync(userId, roadmapId, cancellationToken);
        if (locked is null)
        {
            return null;
        }

        var templateId = await db.Roadmaps.AsNoTracking()
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .Select(r => r.TemplateId)
            .FirstOrDefaultAsync(cancellationToken);
        if (templateId is null
            || !catalog.TryGet(language, templateId, out var template) || template is null)
        {
            return null;
        }

        // Khớp theo tiêu đề ở ngôn ngữ hiện tại hoặc ngôn ngữ kia để không ghi đè mục người dùng tự thêm.
        var byTitle = new Dictionary<string, RoadmapTemplateItemResponse>(StringComparer.OrdinalIgnoreCase);
        var altLanguage = language == UiLanguage.Vi ? UiLanguage.En : UiLanguage.Vi;
        if (catalog.TryGet(altLanguage, templateId, out var altTemplate) && altTemplate is not null)
        {
            for (var wIdx = 0; wIdx < Math.Min(template.Weeks.Count, altTemplate.Weeks.Count); wIdx++)
            {
                var targetItems = template.Weeks[wIdx].Items;
                var altItems = altTemplate.Weeks[wIdx].Items;
                for (var iIdx = 0; iIdx < Math.Min(targetItems.Count, altItems.Count); iIdx++)
                {
                    byTitle.TryAdd(altItems[iIdx].Title.Trim(), targetItems[iIdx]);
                }
            }
        }

        foreach (var week in template.Weeks)
        {
            foreach (var tItem in week.Items)
            {
                byTitle[tItem.Title.Trim()] = tItem;
            }
        }

        var items = await db.Items
            .Where(i => i.RoadmapId == roadmapId && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId))
            .ToListAsync(cancellationToken);

        var now = time.GetUtcNow();
        var updatedCount = 0;
        var playKeysToHeal = new List<(Guid ItemId, string PlayKey)>();
        foreach (var item in items)
        {
            if (!byTitle.TryGetValue(item.Title.Trim(), out var latest))
            {
                continue;
            }

            var targetPlayKey = item.PlayKey ?? latest.PlayKey;
            var changed = item.DescriptionMd != latest.DescriptionMd
                || item.ResourceUrl != latest.ResourceUrl
                || item.PlayKey != targetPlayKey;
            if (!changed)
            {
                continue;
            }

            item.DescriptionMd = latest.DescriptionMd;
            item.ResourceUrl = latest.ResourceUrl;
            item.UpdatedAt = now;
            item.RowVersion += 1;
            updatedCount++;

            if (item.PlayKey is null && latest.PlayKey is not null)
            {
                playKeysToHeal.Add((item.Id, latest.PlayKey));
            }
        }

        if (updatedCount > 0)
        {
            await db.SaveChangesAsync(cancellationToken);
            foreach (var (itemId, playKey) in playKeysToHeal)
            {
                await db.Database.ExecuteSqlAsync(
                    $"""
                    UPDATE items
                    SET play_key = {playKey}
                    WHERE id = {itemId} AND user_id = {userId} AND play_key IS NULL
                    """,
                    cancellationToken);
            }

            await db.Roadmaps
                .Where(r => r.Id == roadmapId && r.UserId == userId)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return new SyncRoadmapContentResponse(updatedCount);
    }

    private void AddHomework(Week week, RoadmapTemplateHomework template, List<Guid> itemIds, DateTimeOffset now)
    {
        var homework = new Homework
        {
            WeekId = week.Id,
            RoadmapId = week.RoadmapId,
            UserId = week.UserId,
            BriefMd = template.BriefMd,
            HintStartMd = template.HintStartMd,
            HintPitfallMd = template.HintPitfallMd,
            SampleMd = template.SampleMd,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Homeworks.Add(homework);
        db.HomeworkCriteria.AddRange(template.Criteria.Select((criterion, index) => new HomeworkCriterion
        {
            HomeworkId = homework.Id,
            UserId = week.UserId,
            Position = index + 1,
            Title = criterion.Title,
            ItemId = criterion.Item is { } number ? itemIds[number - 1] : null,
        }));
    }

    // Đọc qua DbContext.Users để giữ ranh giới module (ADR-0001), không phụ thuộc phần trong của module tài khoản.
    private Task<UiLanguage?> GetUserLanguageAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => (UiLanguage?)u.UiLanguage)
            .FirstOrDefaultAsync(cancellationToken);
}
