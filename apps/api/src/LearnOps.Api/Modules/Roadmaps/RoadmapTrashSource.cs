using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Phần lộ trình, tuần, mục của Thùng rác (FR-13, FR-14, BR-23). Khóa lộ trình → tuần → mục, tính cả dòng đã xóa mềm;
/// mọi thao tác đổi tuần, mục đều khóa lộ trình trước nên giữ khóa lộ trình là đủ để danh sách tuần không đổi.
/// </summary>
public sealed class RoadmapTrashSource(
    LearnOpsDbContext db,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    IReviewCardCleanup reviewCleanup,
    TimeProvider time) : ITrashSource
{
    public bool Handles(ActivityEntityType type) =>
        type is ActivityEntityType.Roadmap or ActivityEntityType.Week or ActivityEntityType.Item;

    public Task<IReadOnlyList<TrashEntry>> ListAsync(
        Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default) =>
        db.ListRoadmapTrashAsync(userId, type, take, cursor, cancellationToken);

    public Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default) =>
        db.FindRoadmapTrashBatchAsync(userId, batchId, cancellationToken);

    public Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(DateTimeOffset deletedBefore, CancellationToken cancellationToken = default) =>
        db.ListExpiredRoadmapTrashAsync(deletedBefore, cancellationToken);

    public async Task<TrashResult> UndoAsync(
        Guid userId, TrashBatch batch, int? deletedStructureVersion, CancellationToken cancellationToken = default)
    {
        var roadmap = await db.LockRoadmapInTrashAsync(userId, batch.RoadmapId!.Value, cancellationToken);
        if (roadmap is null)
        {
            return TrashResult.Gone;
        }

        IReadOnlyList<Guid> restoredItemIds;
        if (batch.Type == ActivityEntityType.Roadmap)
        {
            if (roadmap.DeletedBatchId != batch.BatchId)
            {
                return TrashResult.Gone;
            }

            restoredItemIds = await RestoreRoadmapBatchAsync(userId, roadmap.Id, batch.BatchId, cancellationToken);
        }
        else if (batch.Type == ActivityEntityType.Week)
        {
            var week = await db.LockWeekForUndoAsync(userId, batch, cancellationToken);
            if (week is null)
            {
                return TrashResult.Gone;
            }

            if (roadmap.DeletedAt is not null || roadmap.StructureVersion != deletedStructureVersion)
            {
                return TrashResult.UndoConflict;
            }

            restoredItemIds = await UndoWeekAsync(userId, week, batch.BatchId, cancellationToken);
        }
        else
        {
            var item = await db.LockTrashedItemAsync(userId, batch.Id, roadmap.Id, targetWeekId: null, cancellationToken);
            if (item is null || item.DeletedBatchId != batch.BatchId)
            {
                return TrashResult.Gone;
            }

            if (roadmap.DeletedAt is not null || !await IsWeekActiveAsync(userId, item.WeekId, cancellationToken))
            {
                return TrashResult.UndoConflict;
            }

            await PutItemBackAsync(userId, item, cancellationToken);
            restoredItemIds = [item.Id];
        }

        await noteUnlinker.RelinkItemsAsync(userId, restoredItemIds, batch.BatchId, cancellationToken);
        await errorLogUnlinker.RelinkItemsAsync(userId, restoredItemIds, batch.BatchId, cancellationToken);
        return new TrashResult(TrashStatus.Ok, roadmap.Id, batch.BatchId);
    }

    public async Task<TrashResult> RestoreAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default)
    {
        var roadmap = await LockParentRoadmapAsync(userId, type, id, cancellationToken);
        if (roadmap is null)
        {
            return TrashResult.Gone;
        }

        return type switch
        {
            ActivityEntityType.Roadmap => await RestoreRoadmapAsync(userId, roadmap, cancellationToken),
            ActivityEntityType.Week => await RestoreWeekAsync(userId, roadmap, id, cancellationToken),
            _ => await RestoreItemAsync(userId, roadmap, id, cancellationToken),
        };
    }

    public async Task<TrashResult> PurgeAsync(
        Guid userId, ActivityEntityType type, Guid id, DateTimeOffset? deletedBefore = null, CancellationToken cancellationToken = default)
    {
        var roadmap = await LockParentRoadmapAsync(userId, type, id, cancellationToken);
        if (roadmap is null)
        {
            return TrashResult.Gone;
        }

        int deleted;
        IReadOnlyCollection<Guid> purgedItemIds;

        // Khóa hết các con trước khi xóa dây chuyền để không kẹt chéo với tự lưu đang giữ khóa mục (BR-23).
        if (type == ActivityEntityType.Roadmap)
        {
            if (roadmap.DeletedAt is null)
            {
                return TrashResult.Gone;
            }

            await db.LockRoadmapChildrenAsync(userId, id, cancellationToken);
            purgedItemIds = await db.Items.IgnoreQueryFilters()
                .Where(i => i.RoadmapId == id && i.UserId == userId)
                .Select(i => i.Id)
                .ToListAsync(cancellationToken);
            deleted = await db.Roadmaps.IgnoreQueryFilters()
                .Where(r => r.Id == id && r.UserId == userId && r.DeletedAt != null
                    && (deletedBefore == null || r.DeletedAt < deletedBefore))
                .ExecuteDeleteAsync(cancellationToken);
        }
        else if (type == ActivityEntityType.Week)
        {
            if (await LockRootWeekAsync(userId, roadmap, id, cancellationToken) is null)
            {
                return TrashResult.Gone;
            }

            await db.LockAllWeekItemsAsync(userId, id, cancellationToken);
            purgedItemIds = await db.Items.IgnoreQueryFilters()
                .Where(i => i.WeekId == id && i.UserId == userId)
                .Select(i => i.Id)
                .ToListAsync(cancellationToken);
            deleted = await db.Weeks.IgnoreQueryFilters()
                .Where(w => w.Id == id && w.UserId == userId && w.DeletedAt != null
                    && (deletedBefore == null || w.DeletedAt < deletedBefore))
                .ExecuteDeleteAsync(cancellationToken);
        }
        else
        {
            var item = await db.LockTrashedItemAsync(userId, id, roadmap.Id, targetWeekId: null, cancellationToken);
            if (item is null || !await IsItemRootAsync(userId, roadmap, item, cancellationToken))
            {
                return TrashResult.Gone;
            }

            purgedItemIds = [id];
            deleted = await db.Items.IgnoreQueryFilters()
                .Where(i => i.Id == id && i.UserId == userId && i.DeletedAt != null
                    && (deletedBefore == null || i.DeletedAt < deletedBefore))
                .ExecuteDeleteAsync(cancellationToken);
        }

        if (deleted == 0)
        {
            return TrashResult.Gone;
        }

        if (purgedItemIds.Count > 0)
        {
            await reviewCleanup.DeleteForSourcesAsync(userId, "play_mistake", purgedItemIds, cancellationToken);
            await reviewCleanup.DeleteForSourcesAsync(userId, "lesson_check", purgedItemIds, cancellationToken);
        }

        return new TrashResult(TrashStatus.Ok, roadmap.Id);
    }

    private async Task<TrashResult> RestoreRoadmapAsync(Guid userId, TrashedRoadmap roadmap, CancellationToken cancellationToken)
    {
        if (roadmap.DeletedAt is null)
        {
            return TrashResult.Gone;
        }

        await RestoreRoadmapBatchAsync(userId, roadmap.Id, roadmap.DeletedBatchId, cancellationToken);
        return new TrashResult(TrashStatus.Ok, roadmap.Id, roadmap.DeletedBatchId);
    }

    private async Task<TrashResult> RestoreWeekAsync(
        Guid userId, TrashedRoadmap roadmap, Guid weekId, CancellationToken cancellationToken)
    {
        var week = await LockRootWeekAsync(userId, roadmap, weekId, cancellationToken);
        if (week is null)
        {
            return TrashResult.Gone;
        }

        if (roadmap.DeletedAt is not null)
        {
            return new TrashResult(TrashStatus.ParentInTrash, roadmap.Id);
        }

        var position = await db.Weeks.CountAsync(w => w.RoadmapId == roadmap.Id && w.UserId == userId, cancellationToken) + 1;
        await RestoreWeekWithItemsAsync(userId, week, position, cancellationToken);
        await TouchRoadmapAsync(userId, roadmap.Id, structureChanged: true, cancellationToken);
        return new TrashResult(TrashStatus.Ok, roadmap.Id, week.DeletedBatchId, Position: position);
    }

    private async Task<TrashResult> RestoreItemAsync(
        Guid userId, TrashedRoadmap roadmap, Guid itemId, CancellationToken cancellationToken)
    {
        var target = await FindTargetWeekAsync(userId, roadmap.Id, itemId, cancellationToken);
        var item = await db.LockTrashedItemAsync(userId, itemId, roadmap.Id, target, cancellationToken);
        if (item is null || !await IsItemRootAsync(userId, roadmap, item, cancellationToken))
        {
            return TrashResult.Gone;
        }

        if (roadmap.DeletedAt is not null)
        {
            return new TrashResult(TrashStatus.ParentInTrash, roadmap.Id);
        }

        if (target is null)
        {
            return new TrashResult(TrashStatus.WeekRequired, roadmap.Id);
        }

        var position = await db.Items.CountAsync(i => i.WeekId == target && i.UserId == userId, cancellationToken) + 1;
        await db.Items.IgnoreQueryFilters()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(i => i.DeletedBatchId, (Guid?)null)
                .SetProperty(i => i.WeekId, target.Value)
                .SetProperty(i => i.Position, position), cancellationToken);
        await TouchRoadmapAsync(userId, roadmap.Id, structureChanged: false, cancellationToken);
        return new TrashResult(TrashStatus.Ok, roadmap.Id, item.DeletedBatchId, target, position);
    }

    private async Task<IReadOnlyList<Guid>> RestoreRoadmapBatchAsync(
        Guid userId, Guid roadmapId, Guid? batchId, CancellationToken cancellationToken)
    {
        var (weekIds, itemIds) = await db.LockRoadmapBatchAsync(userId, roadmapId, batchId, cancellationToken);

        // Không đổi updated_at để lộ trình về đúng vị trí cũ trong danh sách.
        await db.Roadmaps.IgnoreQueryFilters()
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(r => r.DeletedBatchId, (Guid?)null), cancellationToken);
        await db.Weeks.IgnoreQueryFilters()
            .Where(w => weekIds.Contains(w.Id) && w.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(w => w.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(w => w.DeletedBatchId, (Guid?)null), cancellationToken);
        await db.Items.IgnoreQueryFilters()
            .Where(i => itemIds.Contains(i.Id) && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(i => i.DeletedBatchId, (Guid?)null), cancellationToken);
        return itemIds;
    }

    private async Task<List<Guid>> UndoWeekAsync(
        Guid userId, TrashedWeek week, Guid batchId, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var moved = await db.LockMovedItemsAsync(userId, week.RoadmapId, batchId, cancellationToken);

        // Mở chỗ cho tuần quay lại; tuần khác không tăng row_version.
        await db.Weeks
            .Where(w => w.RoadmapId == week.RoadmapId && w.UserId == userId && w.Position >= week.Position)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position + 1), cancellationToken);
        var restoredItemIds = await RestoreWeekWithItemsAsync(userId, week, week.Position, cancellationToken);

        if (moved.Count > 0)
        {
            var movedIds = moved.Select(i => i.Id).ToArray();

            // Mục đã tự chuyển đi hoặc xóa riêng không còn moved_batch_id nên không bị kéo về; số thứ tự đánh liền lại (TC-198).
            await db.Database.ExecuteSqlAsync(
                $"""
                WITH ranked AS (
                    SELECT id, row_number() OVER (ORDER BY prev_position, id) AS rn
                    FROM items
                    WHERE id = ANY({movedIds}) AND user_id = {userId}
                )
                UPDATE items AS i
                SET week_id = {week.Id},
                    position = ranked.rn,
                    row_version = i.row_version + 1,
                    updated_at = {now},
                    moved_batch_id = NULL,
                    prev_week_id = NULL,
                    prev_position = NULL
                FROM ranked
                WHERE i.id = ranked.id
                """,
                cancellationToken);

            var hostWeekIds = moved.Select(i => i.WeekId).Distinct().ToArray();
            await db.Database.ExecuteSqlAsync(
                $"""
                WITH ranked AS (
                    SELECT id, row_number() OVER (PARTITION BY week_id ORDER BY position, id) AS rn
                    FROM items
                    WHERE week_id = ANY({hostWeekIds}) AND user_id = {userId} AND deleted_at IS NULL
                )
                UPDATE items AS i
                SET position = ranked.rn
                FROM ranked
                WHERE i.id = ranked.id AND i.position <> ranked.rn
                """,
                cancellationToken);
        }

        await TouchRoadmapAsync(userId, week.RoadmapId, structureChanged: true, cancellationToken);
        return restoredItemIds;
    }

    private async Task<List<Guid>> RestoreWeekWithItemsAsync(
        Guid userId, TrashedWeek week, int position, CancellationToken cancellationToken)
    {
        var itemIds = await db.LockWeekBatchItemsAsync(userId, week, cancellationToken);

        await db.Weeks.IgnoreQueryFilters()
            .Where(w => w.Id == week.Id && w.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(w => w.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(w => w.DeletedBatchId, (Guid?)null)
                .SetProperty(w => w.Position, position), cancellationToken);
        await db.Items.IgnoreQueryFilters()
            .Where(i => itemIds.Contains(i.Id) && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(i => i.DeletedBatchId, (Guid?)null), cancellationToken);
        return itemIds;
    }

    private async Task PutItemBackAsync(Guid userId, TrashedItem item, CancellationToken cancellationToken)
    {
        // Mục khác có thể đã bị xóa hoặc chuyển đi trong lúc chờ: giữ nguyên số cũ sẽ để hở vị trí (TC-199).
        var count = await db.Items.CountAsync(i => i.WeekId == item.WeekId && i.UserId == userId, cancellationToken);
        var position = Math.Min(item.Position, count + 1);

        await db.Items
            .Where(i => i.WeekId == item.WeekId && i.UserId == userId && i.Position >= position)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position + 1), cancellationToken);
        await db.Items.IgnoreQueryFilters()
            .Where(i => i.Id == item.Id && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(i => i.DeletedBatchId, (Guid?)null)
                .SetProperty(i => i.Position, position), cancellationToken);
        await TouchRoadmapAsync(userId, item.RoadmapId, structureChanged: false, cancellationToken);
    }

    /// <summary>Tuần cũ nếu còn; không thì tuần liền trước gần nhất, rồi tới tuần đầu tiên (TC-88).</summary>
    private async Task<Guid?> FindTargetWeekAsync(
        Guid userId, Guid roadmapId, Guid itemId, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<Guid>(
                $"""
                SELECT w.id AS "Value"
                FROM items i
                JOIN weeks home ON home.id = i.week_id
                JOIN weeks w ON w.roadmap_id = i.roadmap_id AND w.user_id = i.user_id AND w.deleted_at IS NULL
                WHERE i.id = {itemId} AND i.user_id = {userId} AND i.roadmap_id = {roadmapId}
                ORDER BY (w.id = home.id) DESC,
                         (w.position < home.position) DESC,
                         CASE WHEN w.position < home.position THEN -w.position ELSE w.position END
                LIMIT 1
                """)
            .ToListAsync(cancellationToken);
        return rows.Count == 0 ? null : rows[0];
    }

    private async Task<TrashedRoadmap?> LockParentRoadmapAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken)
    {
        var roadmapId = type switch
        {
            ActivityEntityType.Roadmap => id,
            ActivityEntityType.Week => await db.Weeks.IgnoreQueryFilters().AsNoTracking()
                .Where(w => w.Id == id && w.UserId == userId && w.DeletedAt != null)
                .Select(w => (Guid?)w.RoadmapId)
                .FirstOrDefaultAsync(cancellationToken),
            _ => await db.Items.IgnoreQueryFilters().AsNoTracking()
                .Where(i => i.Id == id && i.UserId == userId && i.DeletedAt != null)
                .Select(i => (Guid?)i.RoadmapId)
                .FirstOrDefaultAsync(cancellationToken),
        };
        return roadmapId is null ? null : await db.LockRoadmapInTrashAsync(userId, roadmapId.Value, cancellationToken);
    }

    /// <summary>Khóa tuần nếu nó là dòng gốc của lô; tuần đi cùng lô lộ trình thì coi như không có (404).</summary>
    private async Task<TrashedWeek?> LockRootWeekAsync(
        Guid userId, TrashedRoadmap roadmap, Guid weekId, CancellationToken cancellationToken)
    {
        var week = await db.LockTrashedWeekAsync(userId, weekId, cancellationToken);
        return week is null || IsSameBatch(week.DeletedBatchId, roadmap.DeletedBatchId) ? null : week;
    }

    private async Task<bool> IsItemRootAsync(
        Guid userId, TrashedRoadmap roadmap, TrashedItem item, CancellationToken cancellationToken) =>
        !IsSameBatch(item.DeletedBatchId, roadmap.DeletedBatchId)
        && !await db.Weeks.IgnoreQueryFilters().AnyAsync(
            w => w.Id == item.WeekId && w.UserId == userId && w.DeletedBatchId != null && w.DeletedBatchId == item.DeletedBatchId,
            cancellationToken);

    private Task<bool> IsWeekActiveAsync(Guid userId, Guid weekId, CancellationToken cancellationToken) =>
        db.Weeks.AnyAsync(w => w.Id == weekId && w.UserId == userId, cancellationToken);

    private Task<int> TouchRoadmapAsync(
        Guid userId, Guid roadmapId, bool structureChanged, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var step = structureChanged ? 1 : 0;
        return db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.UpdatedAt, now)
                .SetProperty(r => r.StructureVersion, r => r.StructureVersion + step), cancellationToken);
    }

    private static bool IsSameBatch(Guid? child, Guid? parent) => child is not null && child == parent;
}
