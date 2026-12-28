using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Bài tập bị xóa riêng trong Thùng rác (FR-13, FR-17). Tuần hoặc lộ trình của nó cũng vào thùng rác thì bài tập không hiện,
/// khôi phục tuần rồi nó hiện lại. Mọi thao tác khóa lộ trình trước (BR-23).
/// </summary>
public sealed class HomeworkTrashSource(LearnOpsDbContext db, TimeProvider time) : ITrashSource
{
    public bool Handles(ActivityEntityType type) => type is ActivityEntityType.Homework;

    public async Task<IReadOnlyList<TrashEntry>> ListAsync(
        Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default)
    {
        if (type is not null && !Handles(type.Value))
        {
            return [];
        }

        var before = cursor?.UpdatedAt;
        var beforeId = cursor?.Id;
        return await db.Database
            .SqlQuery<HomeworkTrashRow>(
                $"""
                SELECT h.id, w.name AS title, h.deleted_at
                FROM homeworks h
                JOIN weeks w ON w.id = h.week_id AND w.deleted_at IS NULL
                JOIN roadmaps r ON r.id = h.roadmap_id AND r.deleted_at IS NULL
                WHERE h.user_id = {userId} AND h.deleted_at IS NOT NULL
                  AND ({before}::timestamptz IS NULL OR (h.deleted_at, h.id) < ({before}::timestamptz, {beforeId}::uuid))
                ORDER BY h.deleted_at DESC, h.id DESC
                LIMIT {take}
                """)
            .Select(row => new TrashEntry(ActivityEntityType.Homework, row.Id, row.Title, null, null, null, row.DeletedAt))
            .ToListAsync(cancellationToken);
    }

    public Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default) =>
        Deleted(userId)
            .Where(h => h.DeletedBatchId == batchId)
            .Select(h => new TrashBatch(batchId, ActivityEntityType.Homework, h.Id, h.RoadmapId, h.DeletedAt!.Value))
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(
        DateTimeOffset deletedBefore, CancellationToken cancellationToken = default) =>
        await db.Homeworks.IgnoreQueryFilters().AsNoTracking()
            .Where(h => h.DeletedAt < deletedBefore)
            .OrderBy(h => h.DeletedAt).ThenBy(h => h.Id)
            .Select(h => new ExpiredTrash(h.UserId, ActivityEntityType.Homework, h.Id))
            .ToListAsync(cancellationToken);

    public async Task<TrashResult> UndoAsync(
        Guid userId, TrashBatch batch, int? deletedStructureVersion, CancellationToken cancellationToken = default)
    {
        var place = await LockAsync(userId, batch.Id, cancellationToken);
        if (place is null || place.BatchId != batch.BatchId)
        {
            return TrashResult.Gone;
        }

        return await PutBackAsync(userId, batch.Id, place, cancellationToken) is { Status: TrashStatus.Ok } restored
            ? restored
            : TrashResult.UndoConflict;
    }

    public async Task<TrashResult> RestoreAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default)
    {
        var place = await LockAsync(userId, id, cancellationToken);
        return place is null ? TrashResult.Gone : await PutBackAsync(userId, id, place, cancellationToken);
    }

    public async Task<TrashResult> PurgeAsync(
        Guid userId, ActivityEntityType type, Guid id, DateTimeOffset? deletedBefore = null, CancellationToken cancellationToken = default)
    {
        var place = await LockAsync(userId, id, cancellationToken);
        if (place is null || (deletedBefore is null && !place.IsParentActive))
        {
            return TrashResult.Gone;
        }

        var deleted = await Deleted(userId)
            .Where(h => h.Id == id && (deletedBefore == null || h.DeletedAt < deletedBefore))
            .ExecuteDeleteAsync(cancellationToken);
        return deleted == 0 ? TrashResult.Gone : new TrashResult(TrashStatus.Ok, place.RoadmapId);
    }

    private async Task<TrashResult> PutBackAsync(
        Guid userId, Guid id, TrashedHomework place, CancellationToken cancellationToken)
    {
        if (!place.IsParentActive)
        {
            return TrashResult.Gone;
        }

        if (await db.Homeworks.AnyAsync(h => h.WeekId == place.WeekId && h.UserId == userId, cancellationToken))
        {
            return new TrashResult(TrashStatus.HomeworkExists, place.RoadmapId);
        }

        await Deleted(userId)
            .Where(h => h.Id == id)
            .ExecuteUpdateAsync(s => s
                .SetProperty(h => h.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(h => h.DeletedBatchId, (Guid?)null), cancellationToken);
        var now = time.GetUtcNow();
        await db.Roadmaps
            .Where(r => r.Id == place.RoadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);
        return new TrashResult(TrashStatus.Ok, place.RoadmapId, place.BatchId, place.WeekId);
    }

    private async Task<TrashedHomework?> LockAsync(Guid userId, Guid id, CancellationToken cancellationToken)
    {
        var roadmapId = await Deleted(userId)
            .Where(h => h.Id == id)
            .Select(h => (Guid?)h.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);
        if (roadmapId is null || await db.LockRoadmapInTrashAsync(userId, roadmapId.Value, cancellationToken) is null)
        {
            return null;
        }

        // Đọc lại sau khi có khóa: request khác có thể vừa khôi phục hoặc xóa hẳn.
        return await Deleted(userId)
            .Where(h => h.Id == id)
            .Select(h => new TrashedHomework(
                h.RoadmapId,
                h.WeekId,
                h.DeletedBatchId,
                db.Weeks.IgnoreQueryFilters().Any(w => w.Id == h.WeekId && w.DeletedAt == null
                    && db.Roadmaps.IgnoreQueryFilters().Any(r => r.Id == w.RoadmapId && r.DeletedAt == null))))
            .FirstOrDefaultAsync(cancellationToken);
    }

    private IQueryable<Homework> Deleted(Guid userId) =>
        db.Homeworks.IgnoreQueryFilters().AsNoTracking().Where(h => h.UserId == userId && h.DeletedAt != null);

    private sealed record TrashedHomework(Guid RoadmapId, Guid WeekId, Guid? BatchId, bool IsParentActive);

    private sealed record HomeworkTrashRow(Guid Id, string? Title, DateTimeOffset DeletedAt);
}
