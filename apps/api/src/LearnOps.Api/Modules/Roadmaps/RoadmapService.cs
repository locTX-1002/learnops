using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đọc, tạo và đổi tên lộ trình của đúng chủ sở hữu (FR-03, FR-14, NFR-02).</summary>
public sealed class RoadmapService(
    LearnOpsDbContext db,
    IActivityLog activityLog,
    INoteItemCounter noteCounter,
    IErrorLogItemCounter errorLogCounter,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    TimeProvider time)
{
    public async Task<RoadmapListResponse> ListAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var rows = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId)
            .OrderByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new
            {
                r.Id,
                r.Title,
                r.UpdatedAt,
                // Chỉ đếm mục thuộc tuần chưa xóa để khớp số ở trang chi tiết.
                DoneCount = db.Items.Count(i => i.RoadmapId == r.Id && i.UserId == userId && i.Status == ItemStatus.Done
                    && db.Weeks.Any(w => w.Id == i.WeekId)),
                TotalCount = db.Items.Count(i => i.RoadmapId == r.Id && i.UserId == userId
                    && db.Weeks.Any(w => w.Id == i.WeekId)),
            })
            .ToListAsync(cancellationToken);

        var items = rows
            .Select(r => new RoadmapListItemResponse(
                r.Id,
                r.Title,
                RoadmapProgress.CalculatePercent(r.DoneCount, r.TotalCount),
                r.DoneCount,
                r.TotalCount,
                r.UpdatedAt))
            .ToList();

        return new RoadmapListResponse(items);
    }

    public async Task<CreateRoadmapResponse> CreateAsync(
        Guid userId, string title, CancellationToken cancellationToken = default)
    {
        var normalized = RoadmapPolicy.NormalizeTitle(title);
        var now = time.GetUtcNow();
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = normalized,
            StructureVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Roadmaps.Add(roadmap);
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmap.Id,
            ActivityAction.Created,
            RoadmapId: roadmap.Id,
            Before: null,
            After: new RoadmapTitleSnapshot(normalized),
            OccurredAt: now));

        // Một SaveChanges duy nhất để EF Core gói cả lộ trình lẫn nhật ký vào chung transaction.
        await db.SaveChangesAsync(cancellationToken);
        return new CreateRoadmapResponse(roadmap.Id, roadmap.Title, roadmap.StructureVersion, roadmap.CreatedAt);
    }

    public async Task<RoadmapDetailResponse?> GetDetailAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        var roadmap = await db.Roadmaps.AsNoTracking()
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .Select(r => new { r.Id, r.Title, r.StructureVersion })
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmap is null)
        {
            return null;
        }

        var weeks = await db.Weeks.AsNoTracking()
            .Where(w => w.RoadmapId == roadmapId && w.UserId == userId)
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new { w.Id, w.Position, w.Name, w.RowVersion })
            .ToListAsync(cancellationToken);

        if (weeks.Count == 0)
        {
            return new RoadmapDetailResponse(roadmap.Id, roadmap.Title, roadmap.StructureVersion, null, 0, 0, []);
        }

        var weekIds = weeks.Select(w => w.Id).ToArray();
        // Lọc theo danh sách tuần còn sống để không đếm mục thuộc tuần đã ở thùng rác (BR-19).
        var items = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.UserId == userId && weekIds.Contains(i.WeekId))
            .OrderBy(i => i.Position)
            .ThenBy(i => i.Id)
            .Select(i => new { i.Id, i.WeekId, i.Position, i.Title, i.Status, i.RowVersion })
            .ToListAsync(cancellationToken);

        // Gọi tuần tự vì hai counter dùng chung DbContext scoped của request.
        IReadOnlyDictionary<Guid, int> noteCounts = new Dictionary<Guid, int>();
        IReadOnlyDictionary<Guid, int> errorLogCounts = new Dictionary<Guid, int>();
        if (items.Count > 0)
        {
            var itemIds = items.Select(i => i.Id).ToArray();
            noteCounts = await noteCounter.CountByItemsAsync(userId, itemIds, cancellationToken);
            errorLogCounts = await errorLogCounter.CountByItemsAsync(userId, itemIds, cancellationToken);
        }

        var itemsByWeek = items.ToLookup(i => i.WeekId);
        var weekResponses = new List<RoadmapWeekResponse>(weeks.Count);
        var totalDone = 0;
        var totalItems = 0;

        foreach (var week in weeks)
        {
            var weekItems = itemsByWeek[week.Id].ToList();
            var weekDone = 0;
            var itemResponses = new List<RoadmapItemResponse>(weekItems.Count);

            foreach (var item in weekItems)
            {
                if (item.Status == ItemStatus.Done)
                {
                    weekDone++;
                }

                itemResponses.Add(new RoadmapItemResponse(
                    item.Id,
                    item.Position,
                    item.Title,
                    RoadmapPolicy.FormatItemStatus(item.Status),
                    item.RowVersion,
                    noteCounts.GetValueOrDefault(item.Id),
                    errorLogCounts.GetValueOrDefault(item.Id)));
            }

            totalDone += weekDone;
            totalItems += weekItems.Count;

            weekResponses.Add(new RoadmapWeekResponse(
                week.Id,
                week.Position,
                week.Name,
                week.RowVersion,
                RoadmapProgress.CalculatePercent(weekDone, weekItems.Count),
                itemResponses));
        }

        return new RoadmapDetailResponse(
            roadmap.Id,
            roadmap.Title,
            roadmap.StructureVersion,
            RoadmapProgress.CalculatePercent(totalDone, totalItems),
            totalDone,
            totalItems,
            weekResponses);
    }

    public async Task<RenameRoadmapResponse?> RenameAsync(
        Guid userId, Guid roadmapId, string title, CancellationToken cancellationToken = default)
    {
        var normalized = RoadmapPolicy.NormalizeTitle(title);

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa dòng để đọc đúng tên trước khi sửa và không bị lần đổi cấu trúc chen giữa gây lệch before.
        var locked = await db.Database
            .SqlQuery<LockedRoadmapRow>(
                $"SELECT title, updated_at FROM roadmaps WHERE id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (locked.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var current = locked[0];
        if (current.Title == normalized)
        {
            // Rời ô mà không sửa gì: không ghi nhật ký, không đẩy lộ trình lên đầu danh sách.
            await tx.RollbackAsync(cancellationToken);
            return new RenameRoadmapResponse(roadmapId, current.Title, current.UpdatedAt);
        }

        // Lấy giờ sau khi có khóa: lấy trước thì lần lưu sau có thể mang giờ sớm hơn lần lưu trước.
        var now = time.GetUtcNow();

        // ExecuteUpdate bỏ qua concurrency token StructureVersion nên đổi tên không xung đột khi cấu trúc vừa đổi.
        var updated = await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.Title, normalized)
                .SetProperty(r => r.UpdatedAt, now), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmapId,
            ActivityAction.Updated,
            RoadmapId: roadmapId,
            Before: new RoadmapTitleSnapshot(current.Title),
            After: new RoadmapTitleSnapshot(normalized),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new RenameRoadmapResponse(roadmapId, normalized, now);
    }

    public async Task<DeleteRoadmapResponse?> DeleteAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa theo thứ tự bắt buộc: lộ trình -> tuần (id tăng dần) -> mục (id tăng dần) -> ghi chú, lỗi (BR-23).
        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var activeWeekIds = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

        var activeItemIds = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM items WHERE roadmap_id = {roadmapId} AND user_id = {userId} AND deleted_at IS NULL ORDER BY id FOR UPDATE")
            .ToListAsync(cancellationToken);

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        // Không đổi updated_at của lộ trình để hoàn tác đưa lộ trình về đúng vị trí cũ trong danh sách.
        var deletedRoadmap = await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.DeletedAt, now)
                .SetProperty(r => r.DeletedBatchId, batchId), cancellationToken);

        if (deletedRoadmap == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        // Chỉ xóa mềm các id vừa khóa đang sống để tuần/mục đã xóa trước đó giữ nguyên lô cũ (TC-181).
        if (activeWeekIds.Count > 0)
        {
            await db.Weeks
                .Where(w => activeWeekIds.Contains(w.Id) && w.RoadmapId == roadmapId && w.UserId == userId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(w => w.DeletedAt, now)
                    .SetProperty(w => w.DeletedBatchId, batchId), cancellationToken);
        }

        if (activeItemIds.Count > 0)
        {
            await db.Items
                .Where(i => activeItemIds.Contains(i.Id) && i.RoadmapId == roadmapId && i.UserId == userId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.DeletedAt, now)
                    .SetProperty(i => i.DeletedBatchId, batchId)
                    .SetProperty(i => i.MovedBatchId, (Guid?)null)
                    .SetProperty(i => i.PrevWeekId, (Guid?)null)
                    .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);
        }

        // Xóa mềm mục xong mới gỡ liên kết ghi chú/lỗi trong cùng transaction và cùng mã lô (FR-13, TC-163).
        var unlinkedNotes = await noteUnlinker.UnlinkItemsAsync(userId, activeItemIds, batchId, now, cancellationToken);
        var unlinkedErrorLogs = await errorLogUnlinker.UnlinkItemsAsync(userId, activeItemIds, batchId, now, cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmapId,
            ActivityAction.Deleted,
            RoadmapId: roadmapId,
            Before: null,
            After: new DeleteBatchSnapshot(batchId),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new DeleteRoadmapResponse(
            batchId,
            now.AddSeconds(RoadmapPolicy.UndoWindowSeconds),
            unlinkedNotes,
            unlinkedErrorLogs);
    }

    private sealed record LockedRoadmapRow(string Title, DateTimeOffset UpdatedAt);
}
