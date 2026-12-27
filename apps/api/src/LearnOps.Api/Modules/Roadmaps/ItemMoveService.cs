using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Chuyển mục học sang vị trí hoặc tuần khác và đánh số lại các mục còn lại (FR-14, BR-21, BR-23).</summary>
public sealed class ItemMoveService(LearnOpsDbContext db, IActivityLog activityLog, TimeProvider time)
{
    public async Task<MoveItemResult> MoveAsync(
        Guid userId,
        Guid itemId,
        Guid? requestedTargetWeekId,
        int requestedPosition,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .Select(i => (Guid?)i.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return MoveItemResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var place = await db.LockItemRoadmapAsync(userId, itemId, roadmapId.Value, cancellationToken);
        if (place is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var targetWeekId = requestedTargetWeekId ?? place.WeekId;
        var sameWeek = targetWeekId == place.WeekId;
        var weekIdsToLock = sameWeek
            ? [place.WeekId]
            : new[] { place.WeekId, targetWeekId };

        // Khóa cả tuần nguồn và tuần đích để chặn kẹt chéo khi chuyển ngược chiều (TC-179).
        var lockedWeeks = await db.LockWeeksAsync(userId, roadmapId.Value, weekIdsToLock, cancellationToken);

        if (lockedWeeks.All(w => w.Id != place.WeekId))
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var current = await db.LockItemAsync(userId, itemId, place, cancellationToken);
        if (current is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        // Kiểm "không đổi gì" trước khi so phiên bản để trả 200 mà không ghi DB (TC-190b).
        if (sameWeek && current.Position == requestedPosition)
        {
            var samePercent = await db.GetWeekPercentAsync(userId, roadmapId.Value, place.WeekId, cancellationToken) ?? 0;
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Ok(new MoveItemResponse(
                itemId,
                place.WeekId,
                current.Position,
                current.RowVersion,
                samePercent,
                samePercent));
        }

        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Conflict(current.RowVersion);
        }

        if (!sameWeek && lockedWeeks.All(w => w.Id != targetWeekId))
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.InvalidTargetWeek();
        }

        var targetCount = await db.Items
            .Where(i => i.WeekId == targetWeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .CountAsync(cancellationToken);

        var maxPosition = sameWeek ? targetCount : targetCount + 1;
        if (requestedPosition > maxPosition)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.PositionOutOfRange();
        }

        var now = time.GetUtcNow();
        var nextVersion = expectedVersion + 1;

        // Đánh số lại chỉ đổi position, không tăng row_version và không đổi updated_at của mục khác (TC-178).
        if (sameWeek)
        {
            if (requestedPosition < current.Position)
            {
                await db.Items
                    .Where(i => i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                        && i.Id != itemId && i.Position >= requestedPosition && i.Position < current.Position)
                    .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position + 1), cancellationToken);
            }
            else
            {
                await db.Items
                    .Where(i => i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                        && i.Id != itemId && i.Position > current.Position && i.Position <= requestedPosition)
                    .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);
            }
        }
        else
        {
            await db.Items
                .Where(i => i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                    && i.Position > current.Position)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);

            await db.Items
                .Where(i => i.WeekId == targetWeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                    && i.Position >= requestedPosition)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position + 1), cancellationToken);
        }

        // Tự tay chuyển mục thì xóa trắng dữ liệu chờ hoàn tác từ lần xóa tuần trước.
        var updated = await db.Items
            .Where(i => i.Id == itemId && i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value
                && i.UserId == userId && i.RowVersion == expectedVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.WeekId, targetWeekId)
                .SetProperty(i => i.Position, requestedPosition)
                .SetProperty(i => i.RowVersion, nextVersion)
                .SetProperty(i => i.UpdatedAt, now)
                .SetProperty(i => i.MovedBatchId, (Guid?)null)
                .SetProperty(i => i.PrevWeekId, (Guid?)null)
                .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Conflict(current.RowVersion);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Item,
            itemId,
            ActivityAction.Moved,
            RoadmapId: roadmapId.Value,
            Before: new ItemPositionSnapshot(place.WeekId, current.Position),
            After: new ItemPositionSnapshot(targetWeekId, requestedPosition),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);

        int? sourceWeekPercent;
        int targetWeekPercent;
        if (sameWeek)
        {
            targetWeekPercent = await db.GetWeekPercentAsync(userId, roadmapId.Value, targetWeekId, cancellationToken) ?? 0;
            sourceWeekPercent = targetWeekPercent;
        }
        else
        {
            sourceWeekPercent = await db.GetWeekPercentAsync(userId, roadmapId.Value, place.WeekId, cancellationToken);
            targetWeekPercent = await db.GetWeekPercentAsync(userId, roadmapId.Value, targetWeekId, cancellationToken) ?? 0;
        }

        await tx.CommitAsync(cancellationToken);

        return MoveItemResult.Ok(new MoveItemResponse(
            itemId,
            targetWeekId,
            requestedPosition,
            nextVersion,
            sourceWeekPercent,
            targetWeekPercent));
    }
}
