using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đưa tuần vào thùng rác; mục trong tuần đi cùng hoặc chuyển sang tuần khác (FR-13, FR-14, BR-23, BR-27).</summary>
public sealed class WeekDeleteService(
    LearnOpsDbContext db,
    IActivityLog activityLog,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    TimeProvider time)
{
    public async Task<DeleteWeekResult> DeleteAsync(
        Guid userId,
        Guid weekId,
        WeekItemsAction? itemsAction,
        Guid? targetWeekId,
        int expectedStructureVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return DeleteWeekResult.NotFound();
        }

        var newStructureVersion = expectedStructureVersion + 1;
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa lộ trình bằng chính câu UPDATE tăng structure_version để hai lần xóa ngược chiều chạy lần lượt (TC-162).
        var locked = await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId && r.StructureVersion == expectedStructureVersion)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.StructureVersion, newStructureVersion), cancellationToken);

        if (locked == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var activeState = await db.Weeks.AsNoTracking()
                .Where(w => w.Id == weekId && w.UserId == userId)
                .Join(
                    db.Roadmaps.AsNoTracking().Where(r => r.UserId == userId),
                    w => w.RoadmapId,
                    r => r.Id,
                    (_, r) => (int?)r.StructureVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return activeState is null
                ? DeleteWeekResult.NotFound()
                : DeleteWeekResult.Conflict(activeState.Value);
        }

        // Khóa tuần bị xóa và tuần đích theo id tăng dần để tránh kẹt chéo với chuyển mục (BR-23).
        var weekIdsToLock = itemsAction == WeekItemsAction.Move && targetWeekId.HasValue && targetWeekId.Value != weekId
            ? new[] { weekId, targetWeekId.Value }
            : [weekId];

        var lockedWeeks = await db.LockWeeksAsync(userId, roadmapId.Value, weekIdsToLock, cancellationToken);

        var deletedWeek = lockedWeeks.FirstOrDefault(w => w.Id == weekId);
        if (deletedWeek is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return DeleteWeekResult.NotFound();
        }

        var activeItems = await db.LockWeekItemsAsync(userId, roadmapId.Value, weekId, cancellationToken);

        if (activeItems.Count > 0 && itemsAction is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return DeleteWeekResult.ItemsActionRequired();
        }

        if (itemsAction == WeekItemsAction.Move
            && (!targetWeekId.HasValue
                || targetWeekId.Value == weekId
                || lockedWeeks.All(w => w.Id != targetWeekId.Value)))
        {
            await tx.RollbackAsync(cancellationToken);
            return DeleteWeekResult.InvalidTargetWeek();
        }

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        await db.Weeks
            .Where(w => w.Id == weekId && w.RoadmapId == roadmapId.Value && w.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(w => w.DeletedAt, now)
                .SetProperty(w => w.DeletedBatchId, batchId), cancellationToken);

        var unlinkedNotes = 0;
        var unlinkedErrorLogs = 0;
        if (activeItems.Count > 0)
        {
            var activeItemIds = activeItems.Select(i => i.Id).ToArray();
            if (itemsAction == WeekItemsAction.Move)
            {
                var targetMaxPos = await db.Items
                    .Where(i => i.WeekId == targetWeekId!.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId)
                    .MaxAsync(i => (int?)i.Position, cancellationToken) ?? 0;

                // Tăng row_version của mục được chuyển để tab đang mở phiên bản cũ nhận 409 (TC-202a).
                var movedCount = await db.Database.ExecuteSqlRawAsync(
                    """
                    WITH ranked AS (
                        SELECT id, position, ROW_NUMBER() OVER (ORDER BY position, id) AS rn
                        FROM items
                        WHERE id = ANY(@itemIds)
                          AND week_id = @sourceWeekId
                          AND roadmap_id = @roadmapId
                          AND user_id = @userId
                          AND deleted_at IS NULL
                    )
                    UPDATE items AS i
                    SET week_id = @targetWeekId,
                        position = @targetMaxPos + ranked.rn,
                        row_version = i.row_version + 1,
                        updated_at = @now,
                        moved_batch_id = @batchId,
                        prev_week_id = @sourceWeekId,
                        prev_position = ranked.position
                    FROM ranked
                    WHERE i.id = ranked.id
                    """,
                    [
                        new NpgsqlParameter("itemIds", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = activeItemIds },
                        new NpgsqlParameter("sourceWeekId", NpgsqlDbType.Uuid) { Value = weekId },
                        new NpgsqlParameter("targetWeekId", NpgsqlDbType.Uuid) { Value = targetWeekId!.Value },
                        new NpgsqlParameter("targetMaxPos", NpgsqlDbType.Integer) { Value = targetMaxPos },
                        new NpgsqlParameter("roadmapId", NpgsqlDbType.Uuid) { Value = roadmapId.Value },
                        new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                        new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now.ToUniversalTime() },
                        new NpgsqlParameter("batchId", NpgsqlDbType.Uuid) { Value = batchId },
                    ],
                    cancellationToken);

                if (movedCount != activeItemIds.Length)
                {
                    throw new InvalidOperationException("Số mục được chuyển khi xóa tuần không khớp danh sách đã khóa.");
                }
            }
            else
            {
                // Xóa mềm mục trước, gỡ liên kết ghi chú/lỗi sau trong cùng transaction và cùng mã lô (TC-163).
                await db.Items
                    .Where(i => activeItemIds.Contains(i.Id) && i.WeekId == weekId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(i => i.DeletedAt, now)
                        .SetProperty(i => i.DeletedBatchId, batchId)
                        .SetProperty(i => i.MovedBatchId, (Guid?)null)
                        .SetProperty(i => i.PrevWeekId, (Guid?)null)
                        .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);

                unlinkedNotes = await noteUnlinker.UnlinkItemsAsync(userId, activeItemIds, batchId, now, cancellationToken);
                unlinkedErrorLogs = await errorLogUnlinker.UnlinkItemsAsync(userId, activeItemIds, batchId, now, cancellationToken);
            }
        }

        // Đánh số lại các tuần đứng sau không tăng row_version và không đổi updated_at (TC-16).
        await db.Weeks
            .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId && w.Position > deletedWeek.Position)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position - 1), cancellationToken);

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            weekId,
            ActivityAction.Deleted,
            RoadmapId: roadmapId.Value,
            Before: null,
            After: new WeekDeletedSnapshot(batchId, newStructureVersion),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);

        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId.Value && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId))
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Total = g.Count(),
                Done = g.Count(i => i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        var roadmapPercent = RoadmapProgress.CalculatePercent(stats?.Done ?? 0, stats?.Total ?? 0);
        await tx.CommitAsync(cancellationToken);

        return DeleteWeekResult.Ok(new DeleteWeekResponse(
            batchId,
            now.AddSeconds(RoadmapPolicy.UndoWindowSeconds),
            unlinkedNotes,
            unlinkedErrorLogs,
            newStructureVersion,
            roadmapPercent));
    }
}
