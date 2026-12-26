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
        // Chỉ khóa dòng items (FOR SHARE OF items) để giữ thứ tự khóa BR-23, đồng thời kiểm tuần và lộ trình cha chưa xóa.
        var locked = await db.Database
            .SqlQuery<Guid>(
                $"""
                SELECT items.id AS "Value"
                FROM items
                WHERE items.id = {itemId}
                  AND items.user_id = {userId}
                  AND items.deleted_at IS NULL
                  AND EXISTS (
                      SELECT 1
                      FROM weeks w
                      JOIN roadmaps r ON r.id = w.roadmap_id AND r.user_id = w.user_id
                      WHERE w.id = items.week_id
                        AND w.roadmap_id = items.roadmap_id
                        AND w.user_id = items.user_id
                        AND w.deleted_at IS NULL
                        AND r.deleted_at IS NULL
                  )
                FOR SHARE OF items
                """)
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
            .Where(i => i.UserId == userId
                && itemIds.Contains(i.Id)
                && db.Weeks.Any(w => w.Id == i.WeekId && w.RoadmapId == i.RoadmapId && w.UserId == userId)
                && db.Roadmaps.Any(r => r.Id == i.RoadmapId && r.UserId == userId))
            .ToDictionaryAsync(i => i.Id, i => i.Title, cancellationToken);
    }
}
