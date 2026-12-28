using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Bài tập về nhà: đọc, soạn, tích tiêu chí, nộp link, xóa (FR-17). Mọi thao tác ghi khóa dòng lộ trình trước (BR-23);
/// vì ai đụng tới bài tập cũng phải qua khóa đó nên không cần khóa thêm dòng bài tập.
/// </summary>
public sealed class HomeworkService(LearnOpsDbContext db, IActivityLog activityLog, TimeProvider time)
{
    public async Task<HomeworkResponse?> GetAsync(Guid userId, Guid homeworkId, CancellationToken cancellationToken = default)
    {
        var found = await db.Homeworks.AsNoTracking()
            .Where(h => h.Id == homeworkId && h.UserId == userId && db.Roadmaps.Any(r => r.Id == h.RoadmapId))
            .Join(db.Weeks, h => h.WeekId, w => w.Id, (h, w) => new { Homework = h, w.Position, w.Name })
            .FirstOrDefaultAsync(cancellationToken);
        if (found is null)
        {
            return null;
        }

        var criteria = await db.HomeworkCriteria.AsNoTracking()
            .Where(c => c.HomeworkId == homeworkId && c.UserId == userId)
            .OrderBy(c => c.Position)
            .Select(c => new
            {
                c.Id,
                c.Title,
                c.IsMet,
                // Bài học đã vào thùng rác thì không dẫn tới nữa.
                Item = db.Items.Where(i => i.Id == c.ItemId && db.Weeks.Any(w => w.Id == i.WeekId))
                    .Select(i => new { i.Id, i.Title }).FirstOrDefault(),
            })
            .ToListAsync(cancellationToken);

        var homework = found.Homework;
        return new HomeworkResponse(
            homework.Id,
            homework.WeekId,
            found.Position,
            found.Name,
            homework.RoadmapId,
            homework.BriefMd,
            homework.HintStartMd,
            homework.HintPitfallMd,
            homework.SampleMd,
            homework.SubmissionUrl,
            homework.SubmittedAt,
            homework.RowVersion,
            [.. criteria.Select(c => new HomeworkCriterionResponse(c.Id, c.Title, c.IsMet, c.Item?.Id, c.Item?.Title))]);
    }

    public async Task<HomeworkResult> CreateAsync(
        Guid userId, Guid weekId, HomeworkPatch content, CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);
        if (roadmapId is null)
        {
            return HomeworkResult.NotFound;
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        if (await db.LockRoadmapAsync(userId, roadmapId.Value, cancellationToken) is null
            || !await db.Weeks.AnyAsync(w => w.Id == weekId && w.UserId == userId, cancellationToken))
        {
            return HomeworkResult.NotFound;
        }

        if (await db.Homeworks.AnyAsync(h => h.WeekId == weekId && h.UserId == userId, cancellationToken))
        {
            return new HomeworkResult(HomeworkStatus.AlreadyExists);
        }

        var criteria = content.Criteria.Value!;
        if (criteria.Any(c => c.Id is not null) || !await AreItemsValidAsync(userId, roadmapId.Value, criteria, cancellationToken))
        {
            return new HomeworkResult(HomeworkStatus.InvalidCriterion);
        }

        var now = time.GetUtcNow();
        var homework = new Homework
        {
            WeekId = weekId,
            RoadmapId = roadmapId.Value,
            UserId = userId,
            BriefMd = content.BriefMd.Value!,
            HintStartMd = content.HintStartMd.Value,
            HintPitfallMd = content.HintPitfallMd.Value,
            SampleMd = content.SampleMd.Value,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Homeworks.Add(homework);
        db.HomeworkCriteria.AddRange(criteria.Select((draft, index) => NewCriterion(homework, draft, index + 1)));

        Record(homework, ActivityAction.Created, now, new HomeworkSnapshot(weekId, criteria.Count));
        return await SaveAsync(homework, now, tx, cancellationToken);
    }

    public async Task<HomeworkResult> UpdateAsync(
        Guid userId, Guid homeworkId, HomeworkPatch patch, int expectedVersion, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var homework = await LockAsync(userId, homeworkId, cancellationToken);
        if (homework is null)
        {
            return HomeworkResult.NotFound;
        }

        homework.BriefMd = patch.BriefMd.HasValue ? patch.BriefMd.Value! : homework.BriefMd;
        homework.HintStartMd = patch.HintStartMd.HasValue ? patch.HintStartMd.Value : homework.HintStartMd;
        homework.HintPitfallMd = patch.HintPitfallMd.HasValue ? patch.HintPitfallMd.Value : homework.HintPitfallMd;
        homework.SampleMd = patch.SampleMd.HasValue ? patch.SampleMd.Value : homework.SampleMd;
        homework.SubmissionUrl = patch.SubmissionUrl.HasValue ? patch.SubmissionUrl.Value : homework.SubmissionUrl;
        var criteriaValid = !patch.Criteria.HasValue
            || await ReplaceCriteriaAsync(homework, patch.Criteria.Value!, cancellationToken);

        // Gửi lại đúng nội dung đang lưu thì không báo 409 giả (TC-171).
        if (criteriaValid && !db.ChangeTracker.HasChanges())
        {
            return await OkAsync(homework, cancellationToken);
        }

        // Kiểm phiên bản trước: tab cũ gửi tiêu chí vừa bị xóa ở nơi khác phải thấy 409, không phải lỗi nhập liệu.
        if (homework.RowVersion != expectedVersion)
        {
            return HomeworkResult.Conflict(homework.RowVersion);
        }

        if (!criteriaValid)
        {
            return new HomeworkResult(HomeworkStatus.InvalidCriterion);
        }

        if (homework.SubmittedAt is not null && homework.SubmissionUrl is null)
        {
            return new HomeworkResult(HomeworkStatus.LinkRequired);
        }

        homework.RowVersion++;
        var now = time.GetUtcNow();
        Record(homework, ActivityAction.Updated, now, after: null);
        return await SaveAsync(homework, now, tx, cancellationToken);
    }

    /// <summary>Tích từng ô, không kiểm phiên bản: hai tab tích hai ô khác nhau đều được giữ.</summary>
    public async Task<HomeworkResult> TickAsync(
        Guid userId, Guid homeworkId, Guid criterionId, bool isMet, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var homework = await LockAsync(userId, homeworkId, cancellationToken);
        var criterion = homework is null
            ? null
            : await db.HomeworkCriteria.FirstOrDefaultAsync(
                c => c.Id == criterionId && c.HomeworkId == homeworkId && c.UserId == userId, cancellationToken);
        if (homework is null || criterion is null)
        {
            return HomeworkResult.NotFound;
        }

        if (criterion.IsMet == isMet)
        {
            return await OkAsync(homework, cancellationToken);
        }

        criterion.IsMet = isMet;
        return await SaveAsync(homework, time.GetUtcNow(), tx, cancellationToken);
    }

    /// <summary>Nộp bài (BR-52). Máy chủ chỉ lưu link, không bao giờ tự mở link đó.</summary>
    public async Task<HomeworkResult> SubmitAsync(
        Guid userId, Guid homeworkId, string submissionUrl, int expectedVersion, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var homework = await LockAsync(userId, homeworkId, cancellationToken);
        if (homework is null)
        {
            return HomeworkResult.NotFound;
        }

        // Bấm đúp nút Nộp: lần sau thấy đã nộp đúng link này thì vẫn là thành công.
        if (homework.SubmittedAt is not null && homework.SubmissionUrl == submissionUrl)
        {
            return await OkAsync(homework, cancellationToken);
        }

        if (homework.RowVersion != expectedVersion)
        {
            return HomeworkResult.Conflict(homework.RowVersion);
        }

        if (homework.SubmittedAt is null
            && await db.HomeworkCriteria.AnyAsync(c => c.HomeworkId == homeworkId && c.UserId == userId && !c.IsMet, cancellationToken))
        {
            return new HomeworkResult(HomeworkStatus.CriteriaNotMet);
        }

        var now = time.GetUtcNow();
        homework.SubmissionUrl = submissionUrl;
        homework.SubmittedAt ??= now;
        homework.RowVersion++;
        // Không chép link vào nhật ký: nội dung của người dùng chỉ nằm ở một chỗ.
        Record(homework, ActivityAction.StatusChanged, now, after: null);
        return await SaveAsync(homework, now, tx, cancellationToken);
    }

    public async Task<DeleteHomeworkResponse?> DeleteAsync(
        Guid userId, Guid homeworkId, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var homework = await LockAsync(userId, homeworkId, cancellationToken);
        if (homework is null)
        {
            return null;
        }

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();
        homework.DeletedAt = now;
        homework.DeletedBatchId = batchId;
        Record(homework, ActivityAction.Deleted, now, new DeleteBatchSnapshot(batchId));
        await db.SaveChangesAsync(cancellationToken);
        await TouchRoadmapAsync(homework, now, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new DeleteHomeworkResponse(batchId, now.AddSeconds(RoadmapPolicy.UndoWindowSeconds));
    }

    /// <summary>Khóa lộ trình rồi mới đọc bài tập; bài tập, tuần hoặc lộ trình không còn thì trả null.</summary>
    private async Task<Homework?> LockAsync(Guid userId, Guid homeworkId, CancellationToken cancellationToken)
    {
        var roadmapId = await db.Homeworks.AsNoTracking()
            .Where(h => h.Id == homeworkId && h.UserId == userId)
            .Select(h => (Guid?)h.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);
        if (roadmapId is null || await db.LockRoadmapAsync(userId, roadmapId.Value, cancellationToken) is null)
        {
            return null;
        }

        return await db.Homeworks.FirstOrDefaultAsync(
            h => h.Id == homeworkId && h.UserId == userId && db.Weeks.Any(w => w.Id == h.WeekId), cancellationToken);
    }

    /// <summary>Giữ dòng cũ theo id để không mất dấu đã tích.</summary>
    private async Task<bool> ReplaceCriteriaAsync(
        Homework homework, IReadOnlyList<CriterionDraft> drafts, CancellationToken cancellationToken)
    {
        var existing = await db.HomeworkCriteria
            .Where(c => c.HomeworkId == homework.Id && c.UserId == homework.UserId)
            .ToDictionaryAsync(c => c.Id, cancellationToken);
        var keptIds = drafts.Where(d => d.Id is not null).Select(d => d.Id!.Value).ToList();
        if (keptIds.Distinct().Count() != keptIds.Count
            || keptIds.Any(id => !existing.ContainsKey(id))
            || !await AreItemsValidAsync(homework.UserId, homework.RoadmapId, drafts, cancellationToken))
        {
            return false;
        }

        db.HomeworkCriteria.RemoveRange(existing.Values.Where(c => !keptIds.Contains(c.Id)));
        for (var index = 0; index < drafts.Count; index++)
        {
            var draft = drafts[index];
            if (draft.Id is { } id)
            {
                existing[id].Position = index + 1;
                existing[id].Title = draft.Title;
                existing[id].ItemId = draft.ItemId;
            }
            else
            {
                db.HomeworkCriteria.Add(NewCriterion(homework, draft, index + 1));
            }
        }

        return true;
    }

    private async Task<bool> AreItemsValidAsync(
        Guid userId, Guid roadmapId, IReadOnlyList<CriterionDraft> drafts, CancellationToken cancellationToken)
    {
        var itemIds = drafts.Where(d => d.ItemId is not null).Select(d => d.ItemId!.Value).Distinct().ToArray();
        return itemIds.Length == 0
            || await db.Items.CountAsync(
                i => itemIds.Contains(i.Id) && i.UserId == userId && i.RoadmapId == roadmapId, cancellationToken) == itemIds.Length;
    }

    private static HomeworkCriterion NewCriterion(Homework homework, CriterionDraft draft, int position) => new()
    {
        HomeworkId = homework.Id,
        UserId = homework.UserId,
        Position = position,
        Title = draft.Title,
        ItemId = draft.ItemId,
    };

    private void Record(Homework homework, ActivityAction action, DateTimeOffset now, object? after) =>
        activityLog.Record(new ActivityEntry(
            homework.UserId, ActivityEntityType.Homework, homework.Id, action, homework.RoadmapId, After: after, OccurredAt: now));

    private async Task<HomeworkResult> SaveAsync(
        Homework homework,
        DateTimeOffset now,
        IDbContextTransaction tx,
        CancellationToken cancellationToken)
    {
        homework.UpdatedAt = now;
        await db.SaveChangesAsync(cancellationToken);
        await TouchRoadmapAsync(homework, now, cancellationToken);
        var result = await OkAsync(homework, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return result;
    }

    // Sửa bên trong cũng tính là sửa lộ trình (BR-21).
    private Task<int> TouchRoadmapAsync(Homework homework, DateTimeOffset now, CancellationToken cancellationToken) =>
        db.Roadmaps
            .Where(r => r.Id == homework.RoadmapId && r.UserId == homework.UserId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

    private async Task<HomeworkResult> OkAsync(Homework homework, CancellationToken cancellationToken) =>
        new(HomeworkStatus.Ok, await GetAsync(homework.UserId, homework.Id, cancellationToken));
}
