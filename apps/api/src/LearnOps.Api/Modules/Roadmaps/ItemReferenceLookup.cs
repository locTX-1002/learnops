using LearnOps.Api.Data;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

public sealed class ItemReferenceLookup(LearnOpsDbContext db) : IItemReferenceLookup
{
    private static readonly IReadOnlyDictionary<Guid, string> Empty = new Dictionary<Guid, string>();

    public async Task<bool> LockSharedIfActiveAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        // Chạy trong transaction hiện tại để chặn thao tác xóa mục xen giữa trước khi ghi ghi chú (BR-23, TC-165).
        var locked = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE id = {itemId} AND user_id = {userId} AND deleted_at IS NULL FOR SHARE")
            .ToListAsync(cancellationToken);

        return locked.Count > 0;
    }

    public async Task<IReadOnlyDictionary<Guid, string>> GetTitlesAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return Empty;
        }

        return await db.Items.AsNoTracking()
            .Where(i => i.UserId == userId && itemIds.Contains(i.Id))
            .ToDictionaryAsync(i => i.Id, i => i.Title, cancellationToken);
    }
}
