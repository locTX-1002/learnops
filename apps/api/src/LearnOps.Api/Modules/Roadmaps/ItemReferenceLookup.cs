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
        // Khóa cả mục đã xóa mềm: nếu lọc deleted_at ở đây thì không giữ khóa nào, Hoàn tác chen vào giữa
        // và lần tự lưu này xóa mất dấu vết liên kết vừa được gắn lại (TC-200).
        var locked = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE id = {itemId} AND user_id = {userId} FOR SHARE")
            .ToListAsync(cancellationToken);

        // Đọc bằng câu riêng sau khi có khóa để thấy trạng thái vừa commit của mục, tuần và lộ trình.
        return locked.Count > 0 && await db.Items.AsNoTracking()
            .AnyAsync(
                i => i.Id == itemId
                    && i.UserId == userId
                    && db.Weeks.Any(w => w.Id == i.WeekId && w.RoadmapId == i.RoadmapId && w.UserId == userId)
                    && db.Roadmaps.Any(r => r.Id == i.RoadmapId && r.UserId == userId),
                cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, string>> GetTitlesAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return Empty;
        }

        return await ActiveItems(userId, itemIds)
            .ToDictionaryAsync(i => i.Id, i => i.Title, cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, Guid>> GetRoadmapIdsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return new Dictionary<Guid, Guid>();
        }

        return await ActiveItems(userId, itemIds)
            .ToDictionaryAsync(i => i.Id, i => i.RoadmapId, cancellationToken);
    }

    private IQueryable<Item> ActiveItems(Guid userId, IReadOnlyCollection<Guid> itemIds) =>
        db.Items.AsNoTracking()
            .Where(i => i.UserId == userId
                && itemIds.Contains(i.Id)
                && db.Weeks.Any(w => w.Id == i.WeekId && w.RoadmapId == i.RoadmapId && w.UserId == userId)
                && db.Roadmaps.Any(r => r.Id == i.RoadmapId && r.UserId == userId));
}
