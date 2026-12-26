using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

public sealed class NoteItemUnlinker(LearnOpsDbContext db) : INoteItemUnlinker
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

        // HasQueryFilter của Note tự lọc deleted_at IS NULL; không đổi updated_at/row_version để tránh lệch thứ tự và 409 giả (TC-163).
        return await db.Notes
            .Where(n => n.UserId == userId && n.ItemId != null && itemIds.Contains(n.ItemId.Value))
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.PrevItemId, n => n.ItemId)
                .SetProperty(n => n.ItemId, (Guid?)null)
                .SetProperty(n => n.UnlinkedBatchId, batchId)
                .SetProperty(n => n.UnlinkedAt, unlinkedAt), cancellationToken);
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
        return await db.Notes
            .Where(n => n.UserId == userId
                && n.UnlinkedBatchId == batchId
                && n.ItemId == null
                && n.PrevItemId != null
                && itemIds.Contains(n.PrevItemId.Value))
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.ItemId, n => n.PrevItemId)
                .SetProperty(n => n.PrevItemId, (Guid?)null)
                .SetProperty(n => n.UnlinkedBatchId, (Guid?)null)
                .SetProperty(n => n.UnlinkedAt, (DateTimeOffset?)null), cancellationToken);
    }
}
