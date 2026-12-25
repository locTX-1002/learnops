using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class ErrorLogItemCounter(LearnOpsDbContext db) : IErrorLogItemCounter
{
    private static readonly IReadOnlyDictionary<Guid, int> Empty = new Dictionary<Guid, int>();

    public async Task<IReadOnlyDictionary<Guid, int>> CountByItemsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return Empty;
        }

        // HasQueryFilter của ErrorLog tự loại bản ghi trong thùng rác (BR-19); gom nhóm một câu tránh N+1.
        return await db.ErrorLogs.AsNoTracking()
            .Where(e => e.UserId == userId && e.ItemId != null && itemIds.Contains(e.ItemId.Value))
            .GroupBy(e => e.ItemId!.Value)
            .Select(g => new { ItemId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.ItemId, x => x.Count, cancellationToken);
    }
}
