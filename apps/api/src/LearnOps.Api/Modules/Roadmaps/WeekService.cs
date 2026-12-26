using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Thêm, đổi tên, đổi thứ tự và xóa tuần trong lộ trình (FR-14, BR-21, BR-23, BR-27).</summary>
public sealed class WeekService(
    LearnOpsDbContext db,
    IActivityLog activityLog,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    TimeProvider time)
{
    public async Task<CreateWeekResult> CreateAsync(
        Guid userId,
        Guid roadmapId,
        string? normalizedName,
        int? requestedPosition,
        int expectedStructureVersion,
        CancellationToken cancellationToken = default)
    {
        var newStructureVersion = expectedStructureVersion + 1;

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa dòng lộ trình bằng chính câu UPDATE tăng structure_version để chặn hai thao tác cấu trúc chạy chồng.
        var locked = await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId && r.StructureVersion == expectedStructureVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.StructureVersion, newStructureVersion), cancellationToken);

        if (locked == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var currentVersion = await db.Roadmaps.AsNoTracking()
                .Where(r => r.Id == roadmapId && r.UserId == userId)
                .Select(r => (int?)r.StructureVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return currentVersion is null
                ? CreateWeekResult.NotFound()
                : CreateWeekResult.Conflict(currentVersion.Value);
        }

        // Lấy giờ sau khi có khóa để thứ tự updated_at khớp thứ tự commit.
        var now = time.GetUtcNow();
        var weekCount = await db.Weeks
            .Where(w => w.RoadmapId == roadmapId && w.UserId == userId)
            .CountAsync(cancellationToken);

        var targetPosition = requestedPosition ?? (weekCount + 1);
        if (targetPosition > weekCount + 1)
        {
            await tx.RollbackAsync(cancellationToken);
            return CreateWeekResult.PositionOutOfRange();
        }

        if (targetPosition <= weekCount)
        {
            // Đánh số lại bằng một câu SQL để không tăng row_version của các tuần sau (TC-168).
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId && w.UserId == userId && w.Position >= targetPosition)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(w => w.Position, w => w.Position + 1), cancellationToken);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        var week = new Week
        {
            RoadmapId = roadmapId,
            UserId = userId,
            Position = targetPosition,
            Name = normalizedName,
            RowVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Weeks.Add(week);
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            week.Id,
            ActivityAction.Created,
            RoadmapId: roadmapId,
            Before: null,
            After: new WeekCreatedSnapshot(week.Position, week.Name),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return CreateWeekResult.Ok(new CreateWeekResponse(
            week.Id,
            week.Position,
            week.Name,
            week.RowVersion,
            newStructureVersion));
    }

    public async Task<RenameWeekResult> RenameAsync(
        Guid userId,
        Guid weekId,
        string? normalizedName,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        // Đọc roadmap_id chưa khóa để biết cần khóa lộ trình nào trước; sau khi khóa phải kiểm lại tuần còn sống.
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return RenameWeekResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa lộ trình FOR NO KEY UPDATE trước tuần để tránh kẹt chéo với thao tác xóa/thêm tuần (BR-23).
        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.NotFound();
        }

        // EFCore.NamingConventions ánh xạ record sang cột snake_case trong SqlQuery.
        var lockedWeeks = await db.Database
            .SqlQuery<LockedWeekRow>(
                $"SELECT name, row_version FROM weeks WHERE id = {weekId} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedWeeks.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.NotFound();
        }

        var current = lockedWeeks[0];
        // So không đổi gì trước khi so phiên bản để rời ô mà không sửa không báo 409 giả (TC-171).
        if (current.Name == normalizedName)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.Ok(new RenameWeekResponse(weekId, current.Name, current.RowVersion));
        }

        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.Conflict(current.RowVersion);
        }

        var now = time.GetUtcNow();
        var nextVersion = expectedVersion + 1;

        var updated = await db.Weeks
            .Where(w => w.Id == weekId && w.RoadmapId == roadmapId.Value && w.UserId == userId && w.RowVersion == expectedVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(w => w.Name, normalizedName)
                .SetProperty(w => w.RowVersion, nextVersion)
                .SetProperty(w => w.UpdatedAt, now), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var latestVersion = await db.Weeks.AsNoTracking()
                .Where(w => w.Id == weekId && w.UserId == userId)
                .Select(w => (int?)w.RowVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return latestVersion is null
                ? RenameWeekResult.NotFound()
                : RenameWeekResult.Conflict(latestVersion.Value);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            weekId,
            ActivityAction.Updated,
            RoadmapId: roadmapId.Value,
            Before: new WeekNameSnapshot(current.Name),
            After: new WeekNameSnapshot(normalizedName),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return RenameWeekResult.Ok(new RenameWeekResponse(weekId, normalizedName, nextVersion));
    }

    public async Task<MoveWeekResult> MoveAsync(
        Guid userId,
        Guid weekId,
        int requestedPosition,
        int expectedStructureVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return MoveWeekResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa lộ trình FOR NO KEY UPDATE trước để không kẹt chéo với thao tác thêm/xóa tuần (BR-23).
        var lockedRoadmaps = await db.Database
            .SqlQuery<int>(
                $"SELECT structure_version AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmaps.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.NotFound();
        }

        var currentStructureVersion = lockedRoadmaps[0];
        var lockedWeeks = await db.Database
            .SqlQuery<LockedWeekPositionRow>(
                $"SELECT id, position FROM weeks WHERE roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

        var currentWeek = lockedWeeks.FirstOrDefault(w => w.Id == weekId);
        if (currentWeek is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.NotFound();
        }

        // Kiểm "không đổi gì" trước khi so phiên bản để trả 200 mà không ghi DB (TC-190c).
        if (currentWeek.Position == requestedPosition)
        {
            var currentOrder = lockedWeeks
                .OrderBy(w => w.Position)
                .ThenBy(w => w.Id)
                .Select(w => new MoveWeekItemDto(w.Id, w.Position))
                .ToList();
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Ok(new MoveWeekResponse(currentStructureVersion, currentOrder));
        }

        if (currentStructureVersion != expectedStructureVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Conflict(currentStructureVersion);
        }

        if (requestedPosition > lockedWeeks.Count)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.PositionOutOfRange();
        }

        var currentPos = currentWeek.Position;
        var newStructureVersion = expectedStructureVersion + 1;
        var now = time.GetUtcNow();

        // Đánh số lại chỉ đổi position, không tăng row_version hay đổi updated_at của tuần (TC-180).
        if (requestedPosition < currentPos)
        {
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId
                    && w.Id != weekId && w.Position >= requestedPosition && w.Position < currentPos)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position + 1), cancellationToken);
        }
        else
        {
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId
                    && w.Id != weekId && w.Position > currentPos && w.Position <= requestedPosition)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position - 1), cancellationToken);
        }

        await db.Weeks
            .Where(w => w.Id == weekId && w.RoadmapId == roadmapId.Value && w.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, requestedPosition), cancellationToken);

        var roadmapUpdated = await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId && r.StructureVersion == expectedStructureVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.StructureVersion, newStructureVersion)
                .SetProperty(r => r.UpdatedAt, now), cancellationToken);

        if (roadmapUpdated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Conflict(currentStructureVersion);
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            weekId,
            ActivityAction.Moved,
            RoadmapId: roadmapId.Value,
            Before: new WeekPositionSnapshot(currentPos),
            After: new WeekPositionSnapshot(requestedPosition),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        var updatedOrder = await db.Weeks.AsNoTracking()
            .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId)
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new MoveWeekItemDto(w.Id, w.Position))
            .ToListAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return MoveWeekResult.Ok(new MoveWeekResponse(newStructureVersion, updatedOrder));
    }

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

        var lockedWeeks = await db.Database
            .SqlQueryRaw<LockedWeekPositionRow>(
                """
                SELECT id, position
                FROM weeks
                WHERE id = ANY(@ids)
                  AND roadmap_id = @roadmapId
                  AND user_id = @userId
                  AND deleted_at IS NULL
                ORDER BY id
                FOR UPDATE
                """,
                new NpgsqlParameter("ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = weekIdsToLock },
                new NpgsqlParameter("roadmapId", NpgsqlDbType.Uuid) { Value = roadmapId.Value },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId })
            .ToListAsync(cancellationToken);

        var deletedWeek = lockedWeeks.FirstOrDefault(w => w.Id == weekId);
        if (deletedWeek is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return DeleteWeekResult.NotFound();
        }

        var activeItems = await db.Database
            .SqlQuery<LockedItemPositionRow>(
                $"SELECT id, position FROM items WHERE week_id = {weekId} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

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

    private sealed record LockedWeekRow(string? Name, int RowVersion);

    private sealed record LockedWeekPositionRow(Guid Id, int Position);

    private sealed record LockedItemPositionRow(Guid Id, int Position);
}
