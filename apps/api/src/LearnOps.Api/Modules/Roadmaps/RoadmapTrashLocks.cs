using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Khóa cho Thùng rác: cùng thứ tự với <see cref="RoadmapLocks"/> nhưng thấy cả dòng đã xóa mềm (BR-23).</summary>
internal static class RoadmapTrashLocks
{
    public static async Task<TrashedRoadmap?> LockRoadmapInTrashAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<TrashedRoadmap>(
                $"SELECT id, structure_version, deleted_at, deleted_batch_id FROM roadmaps WHERE id = {roadmapId} AND user_id = {userId} FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }

    /// <summary>Khóa mọi tuần, mục của lộ trình, kể cả đã xóa, để xóa dây chuyền không kẹt chéo với tự lưu đang giữ khóa mục.</summary>
    public static async Task LockRoadmapChildrenAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, CancellationToken cancellationToken)
    {
        await db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM weeks WHERE roadmap_id = {roadmapId} AND user_id = {userId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);
        await db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM items WHERE roadmap_id = {roadmapId} AND user_id = {userId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);
    }

    /// <summary>Tuần, mục cùng lô xóa với lộ trình. Dòng đã vào thùng rác từ trước mang lô khác nên không có ở đây (TC-181).</summary>
    public static async Task<LockedRoadmapTree> LockRoadmapBatchAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid? batchId, CancellationToken cancellationToken)
    {
        var weekIds = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_batch_id = {batchId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);
        var itemIds = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_batch_id = {batchId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);
        return new LockedRoadmapTree(weekIds, itemIds);
    }

    public static async Task<TrashedWeek?> LockTrashedWeekAsync(
        this LearnOpsDbContext db, Guid userId, Guid weekId, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<TrashedWeek>(
                $"SELECT id, roadmap_id, position, deleted_at, deleted_batch_id FROM weeks WHERE id = {weekId} AND user_id = {userId} AND deleted_at IS NOT NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }

    /// <summary>Khóa cả tuần đang giữ mục đã chuyển, vì hoàn tác sẽ đánh số lại các tuần này.</summary>
    public static async Task<TrashedWeek?> LockWeekForUndoAsync(
        this LearnOpsDbContext db, Guid userId, TrashBatch batch, CancellationToken cancellationToken)
    {
        var weeks = await db.Database
            .SqlQuery<TrashedWeek>(
                $"""
                SELECT id, roadmap_id, position, deleted_at, deleted_batch_id
                FROM weeks
                WHERE user_id = {userId}
                  AND (id = {batch.Id} OR id IN (
                      SELECT week_id FROM items WHERE user_id = {userId} AND moved_batch_id = {batch.BatchId}))
                ORDER BY id
                FOR UPDATE
                """)
            .ToListAsync(cancellationToken);
        return weeks.FirstOrDefault(w => w.Id == batch.Id && w.DeletedBatchId == batch.BatchId);
    }

    public static Task LockAllWeekItemsAsync(
        this LearnOpsDbContext db, Guid userId, Guid weekId, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM items WHERE week_id = {weekId} AND user_id = {userId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    public static Task<List<Guid>> LockWeekBatchItemsAsync(
        this LearnOpsDbContext db, Guid userId, TrashedWeek week, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE week_id = {week.Id} AND user_id = {userId} AND deleted_batch_id = {week.DeletedBatchId} ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    /// <summary>Mục đã được chuyển sang tuần khác khi xóa tuần này.</summary>
    public static Task<List<MovedItem>> LockMovedItemsAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid batchId, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<MovedItem>(
                $"SELECT id, week_id FROM items WHERE user_id = {userId} AND roadmap_id = {roadmapId} AND moved_batch_id = {batchId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    /// <summary>Khóa tuần cũ của mục và tuần sẽ nhận mục (nếu có), rồi tới mục trong thùng rác.</summary>
    public static async Task<TrashedItem?> LockTrashedItemAsync(
        this LearnOpsDbContext db, Guid userId, Guid itemId, Guid roadmapId, Guid? targetWeekId, CancellationToken cancellationToken)
    {
        await db.Database
            .SqlQuery<Guid>(
                $"""
                SELECT id AS "Value"
                FROM weeks
                WHERE user_id = {userId}
                  AND (id = {targetWeekId} OR id = (SELECT week_id FROM items WHERE id = {itemId} AND user_id = {userId}))
                ORDER BY id
                FOR UPDATE
                """)
            .ToListAsync(cancellationToken);

        var rows = await db.Database
            .SqlQuery<TrashedItem>(
                $"SELECT id, roadmap_id, week_id, position, deleted_batch_id FROM items WHERE id = {itemId} AND user_id = {userId} AND roadmap_id = {roadmapId} AND deleted_at IS NOT NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }
}

internal sealed record TrashedRoadmap(Guid Id, int StructureVersion, DateTimeOffset? DeletedAt, Guid? DeletedBatchId);

internal sealed record TrashedWeek(Guid Id, Guid RoadmapId, int Position, DateTimeOffset? DeletedAt, Guid? DeletedBatchId);

internal sealed record TrashedItem(Guid Id, Guid RoadmapId, Guid WeekId, int Position, Guid? DeletedBatchId);

internal sealed record MovedItem(Guid Id, Guid WeekId);
