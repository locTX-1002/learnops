using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

public sealed class NoteItemCounter(LearnOpsDbContext db) : INoteItemCounter
{
    private static readonly IReadOnlyDictionary<Guid, int> Empty = new Dictionary<Guid, int>();

    public async Task<IReadOnlyDictionary<Guid, int>> CountByItemsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return Empty;
        }

        // HasQueryFilter của Note tự loại bản ghi trong thùng rác (BR-19); gom nhóm một câu tránh N+1.
        return await db.Notes.AsNoTracking()
            .Where(n => n.UserId == userId && n.ItemId != null && itemIds.Contains(n.ItemId.Value))
            .GroupBy(n => n.ItemId!.Value)
            .Select(g => new { ItemId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.ItemId, x => x.Count, cancellationToken);
    }
}
