using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đưa mục học vào thùng rác và gỡ ghi chú, lỗi đang gắn với nó (FR-13, BR-23).</summary>
public sealed class ItemDeleteService(
    LearnOpsDbContext db,
    IActivityLog activityLog,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    TimeProvider time)
{
    public async Task<DeleteItemResponse?> DeleteAsync(
        Guid userId,
        Guid itemId,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .Select(i => (Guid?)i.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return null;
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var place = await db.LockItemRoadmapAsync(userId, itemId, roadmapId.Value, cancellationToken);
        if (place is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        if (await db.LockWeekAsync(userId, roadmapId.Value, place.WeekId, cancellationToken) is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var current = await db.LockItemAsync(userId, itemId, place, cancellationToken);
        if (current is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        var deleted = await db.Items
            .Where(i => i.Id == itemId && i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, now)
                .SetProperty(i => i.DeletedBatchId, batchId)
                .SetProperty(i => i.MovedBatchId, (Guid?)null)
                .SetProperty(i => i.PrevWeekId, (Guid?)null)
                .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);

        if (deleted == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        // Đánh số lại các mục sau không tăng row_version và không đổi updated_at.
        await db.Items
            .Where(i => i.WeekId == place.WeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                && i.Position > current.Position)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        // Xóa mềm mục trước, gỡ liên kết ghi chú/lỗi sau trong cùng transaction và cùng mã lô (TC-14, TC-163).
        var unlinkedNotes = await noteUnlinker.UnlinkItemsAsync(userId, [itemId], batchId, now, cancellationToken);
        var unlinkedErrorLogs = await errorLogUnlinker.UnlinkItemsAsync(userId, [itemId], batchId, now, cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Item,
            itemId,
            ActivityAction.Deleted,
            RoadmapId: roadmapId.Value,
            Before: null,
            After: new DeleteBatchSnapshot(batchId),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        var (weekPercent, roadmapPercent) = await db.GetProgressAsync(userId, place, cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new DeleteItemResponse(
            batchId,
            now.AddSeconds(RoadmapPolicy.UndoWindowSeconds),
            unlinkedNotes,
            unlinkedErrorLogs,
            weekPercent,
            roadmapPercent);
    }
}
