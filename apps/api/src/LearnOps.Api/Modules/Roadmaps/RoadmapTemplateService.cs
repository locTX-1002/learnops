using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

public enum CreateFromTemplateStatus
{
    Ok,
    Unauthenticated,
    NotFound,
}

public sealed record CreateFromTemplateResult(CreateFromTemplateStatus Status, CreateRoadmapResponse? Roadmap)
{
    public static CreateFromTemplateResult Ok(CreateRoadmapResponse roadmap) => new(CreateFromTemplateStatus.Ok, roadmap);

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

        var now = time.GetUtcNow();
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = template.Title,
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
        await tx.CommitAsync(cancellationToken);

        return CreateFromTemplateResult.Ok(
            new CreateRoadmapResponse(roadmap.Id, roadmap.Title, roadmap.StructureVersion, roadmap.CreatedAt));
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
