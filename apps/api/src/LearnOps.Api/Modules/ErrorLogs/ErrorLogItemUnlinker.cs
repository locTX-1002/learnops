using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class ErrorLogItemUnlinker(LearnOpsDbContext db) : IErrorLogItemUnlinker
{
    public async Task<int> UnlinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        DateTimeOffset unlinkedAt,
        CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return 0;
        }

        // HasQueryFilter của ErrorLog tự lọc deleted_at IS NULL; không đổi updated_at/row_version để tránh lệch thứ tự và 409 giả (TC-163).
        return await db.ErrorLogs
            .Where(e => e.UserId == userId && e.ItemId != null && itemIds.Contains(e.ItemId.Value))
            .ExecuteUpdateAsync(s => s
                .SetProperty(e => e.PrevItemId, e => e.ItemId)
                .SetProperty(e => e.ItemId, (Guid?)null)
                .SetProperty(e => e.UnlinkedBatchId, batchId)
                .SetProperty(e => e.UnlinkedAt, unlinkedAt), cancellationToken);
    }

    public async Task<int> RelinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return 0;
        }

        // Dòng đã gắn sang mục khác (item_id có giá trị) hoặc đã vào thùng rác thì giữ nguyên, không kéo về.
        return await db.ErrorLogs
            .Where(e => e.UserId == userId
                && e.UnlinkedBatchId == batchId
                && e.ItemId == null
                && e.PrevItemId != null
                && itemIds.Contains(e.PrevItemId.Value))
            .ExecuteUpdateAsync(s => s
                .SetProperty(e => e.ItemId, e => e.PrevItemId)
                .SetProperty(e => e.PrevItemId, (Guid?)null)
                .SetProperty(e => e.UnlinkedBatchId, (Guid?)null)
                .SetProperty(e => e.UnlinkedAt, (DateTimeOffset?)null), cancellationToken);
    }
}
