using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Mọi khóa dòng đang sống của lộ trình, tuần, mục. Thứ tự bắt buộc: lộ trình → tuần → mục, nhiều dòng cùng bảng thì id tăng dần (BR-23).
/// Đảo thứ tự là hai thao tác có thể chờ nhau mãi (deadlock). Gọi trong transaction; dòng không còn thì trả null hoặc danh sách thiếu dòng đó.
/// </summary>
internal static class RoadmapLocks
{
    public static async Task<LockedRoadmap?> LockRoadmapAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, CancellationToken cancellationToken)
    {
        // EFCore.NamingConventions ánh xạ record sang cột snake_case trong SqlQuery.
        var rows = await db.Database
            .SqlQuery<LockedRoadmap>(
                $"SELECT title, structure_version, updated_at, paused_at FROM roadmaps WHERE id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }

    /// <summary>Khóa cả lộ trình cùng mọi tuần, mục đang sống để xóa.</summary>
    public static async Task<LockedRoadmapTree?> LockRoadmapTreeAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, CancellationToken cancellationToken)
    {
        var roadmaps = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (roadmaps.Count == 0)
        {
            return null;
        }

        var weeks = await db.LockAllWeeksAsync(userId, roadmapId, cancellationToken);
        var itemIds = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);
        return new LockedRoadmapTree([.. weeks.Select(w => w.Id)], itemIds);
    }

    /// <summary>
    /// Khóa lộ trình chứa mục rồi mới đọc mục đang ở tuần nào: đọc tuần trước khi có khóa thì mục có thể vừa bị chuyển đi.
    /// </summary>
    public static async Task<ItemPlace?> LockItemRoadmapAsync(
        this LearnOpsDbContext db, Guid userId, Guid itemId, Guid roadmapId, CancellationToken cancellationToken)
    {
        if (await db.LockRoadmapAsync(userId, roadmapId, cancellationToken) is null)
        {
            return null;
        }

        return await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.RoadmapId == roadmapId && i.UserId == userId)
            .Select(i => new ItemPlace(i.RoadmapId, i.WeekId))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public static async Task<LockedWeek?> LockWeekAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<LockedWeek>(
                $"SELECT name, row_version FROM weeks WHERE id = {weekId} AND roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }

    /// <summary>Khóa nhẹ hơn cho thao tác chỉ sửa nội dung mục, không đổi số thứ tự trong tuần.</summary>
    public static async Task<bool> LockWeekForItemEditAsync(
        this LearnOpsDbContext db, Guid userId, ItemPlace place, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE id = {place.WeekId} AND roadmap_id = {place.RoadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);
        return rows.Count > 0;
    }

    public static Task<List<LockedPosition>> LockWeeksAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid[] weekIds, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<LockedPosition>(
                $"SELECT id, position FROM weeks WHERE id = ANY({weekIds}) AND roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    public static Task<List<LockedPosition>> LockAllWeeksAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<LockedPosition>(
                $"SELECT id, position FROM weeks WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    public static Task<List<LockedPosition>> LockWeekItemsAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken) =>
        db.Database
            .SqlQuery<LockedPosition>(
                $"SELECT id, position FROM items WHERE week_id = {weekId} AND roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

    public static async Task<LockedItem?> LockItemAsync(
        this LearnOpsDbContext db, Guid userId, Guid itemId, ItemPlace place, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<LockedItem>(
                $"SELECT position, row_version FROM items WHERE id = {itemId} AND week_id = {place.WeekId} AND roadmap_id = {place.RoadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }

    public static async Task<LockedItemContent?> LockItemContentAsync(
        this LearnOpsDbContext db, Guid userId, Guid itemId, ItemPlace place, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<LockedItemContent>(
                $"SELECT title, description_md, resource_url, status::text AS status, completed_at, row_version FROM items WHERE id = {itemId} AND week_id = {place.WeekId} AND roadmap_id = {place.RoadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        return rows.FirstOrDefault();
    }
}

internal sealed record LockedRoadmap(string Title, int StructureVersion, DateTimeOffset UpdatedAt, DateTimeOffset? PausedAt);

internal sealed record LockedRoadmapTree(IReadOnlyList<Guid> WeekIds, IReadOnlyList<Guid> ItemIds);

internal sealed record ItemPlace(Guid RoadmapId, Guid WeekId);

internal sealed record LockedWeek(string? Name, int RowVersion);

internal sealed record LockedPosition(Guid Id, int Position);

internal sealed record LockedItem(int Position, int RowVersion);

internal sealed record LockedItemContent(
    string Title,
    string? DescriptionMd,
    string? ResourceUrl,
    string Status,
    DateTimeOffset? CompletedAt,
    int RowVersion);
