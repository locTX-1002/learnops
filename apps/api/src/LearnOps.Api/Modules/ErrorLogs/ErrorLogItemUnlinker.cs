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
}
