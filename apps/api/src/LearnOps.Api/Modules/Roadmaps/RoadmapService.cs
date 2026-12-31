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
    TimeProvider time,
    RoadmapTemplateCatalog templateCatalog)
{
    public async Task<RoadmapListResponse> ListAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var rows = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId)
            .OrderByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new { r.Id, r.Title, r.UpdatedAt, r.TemplateId, r.PausedAt })
            .ToListAsync(cancellationToken);

        var outlines = await db.GetRoadmapOutlinesAsync(userId, [.. rows.Select(r => r.Id)], cancellationToken);
        var items = rows
            .Select(r =>
            {
                var outline = outlines.GetValueOrDefault(r.Id, RoadmapOutline.Empty);
                return new RoadmapListItemResponse(
                    r.Id,
                    r.Title,
                    RoadmapProgress.CalculatePercent(outline.DoneCount, outline.TotalCount),
                    outline.DoneCount,
                    outline.TotalCount,
                    r.UpdatedAt,
                    r.TemplateId,
                    outline.Status(r.PausedAt),
                    outline.NextStep);
            })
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

    public async Task<CreateRoadmapResponse> CreateFromDraftAsync(
        Guid userId,
        CreateRoadmapFromDraftRequest request,
        CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var title = RoadmapPolicy.NormalizeTitle(request.Title);
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = title,
            StructureVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Roadmaps.Add(roadmap);

        for (var wIdx = 0; wIdx < request.Weeks.Count; wIdx++)
        {
            var draftWeek = request.Weeks[wIdx];
            var week = new Week
            {
                RoadmapId = roadmap.Id,
                UserId = userId,
                Position = wIdx + 1,
                Name = draftWeek.Title.Trim(),
                RowVersion = 0,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.Weeks.Add(week);

            for (var iIdx = 0; iIdx < draftWeek.Items.Count; iIdx++)
            {
                var draftItem = draftWeek.Items[iIdx];
                var item = new Item
                {
                    WeekId = week.Id,
                    RoadmapId = roadmap.Id,
                    UserId = userId,
                    Position = iIdx + 1,
                    Title = draftItem.Title.Trim(),
                    DescriptionMd = string.IsNullOrWhiteSpace(draftItem.DescriptionMd) ? null : draftItem.DescriptionMd.Trim(),
                    Status = ItemStatus.Todo,
                    RowVersion = 0,
                    CreatedAt = now,
                    UpdatedAt = now,
                };
                db.Items.Add(item);
            }
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmap.Id,
            ActivityAction.Created,
            RoadmapId: roadmap.Id,
            Before: null,
            After: new RoadmapTitleSnapshot(title),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        return new CreateRoadmapResponse(roadmap.Id, roadmap.Title, roadmap.StructureVersion, roadmap.CreatedAt);
    }

    public async Task<RoadmapDetailResponse?> GetDetailAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        var roadmap = await db.Roadmaps.AsNoTracking()
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .Select(r => new { r.Id, r.Title, r.StructureVersion, r.TemplateId, r.PausedAt })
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
            return new RoadmapDetailResponse(
                roadmap.Id, roadmap.Title, roadmap.StructureVersion, null, 0, 0,
                roadmap.TemplateId, RoadmapPolicy.DetermineStatus(roadmap.PausedAt, 0, 0, allHomeworkSubmitted: true), []);
        }

        var weekIds = weeks.Select(w => w.Id).ToArray();
        // Lọc theo danh sách tuần còn sống để không đếm mục thuộc tuần đã ở thùng rác (BR-19).
        var items = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.UserId == userId && weekIds.Contains(i.WeekId))
            .OrderBy(i => i.Position)
            .ThenBy(i => i.Id)
            .Select(i => new { i.Id, i.WeekId, i.Position, i.Title, i.Status, i.RowVersion, i.PlayKey })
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

        var homeworks = await db.GetWeekHomeworksAsync(userId, weekIds, cancellationToken);
        var isOpen = true;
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
                    errorLogCounts.GetValueOrDefault(item.Id),
                    item.PlayKey ?? templateCatalog.ResolvePlayKey(roadmap.TemplateId, item.Title)));
            }

            totalDone += weekDone;
            totalItems += weekItems.Count;

            weekResponses.Add(new RoadmapWeekResponse(
                week.Id,
                week.Position,
                week.Name,
                week.RowVersion,
                RoadmapProgress.CalculatePercent(weekDone, weekItems.Count),
                isOpen,
                homeworks.GetValueOrDefault(week.Id),
                itemResponses));

            // Bài tập chưa nộp đóng mọi tuần đứng sau (BR-50).
            isOpen &= homeworks.GetValueOrDefault(week.Id) is not { IsSubmitted: false };
        }

        return new RoadmapDetailResponse(
            roadmap.Id,
            roadmap.Title,
            roadmap.StructureVersion,
            RoadmapProgress.CalculatePercent(totalDone, totalItems),
            totalDone,
            totalItems,
            roadmap.TemplateId,
            // Hết vòng lặp mà vẫn mở nghĩa là không tuần nào còn bài tập chưa nộp.
            RoadmapPolicy.DetermineStatus(roadmap.PausedAt, totalDone, totalItems, allHomeworkSubmitted: isOpen),
            weekResponses);
    }

    public async Task<RenameRoadmapResponse?> RenameAsync(
        Guid userId, Guid roadmapId, string title, CancellationToken cancellationToken = default)
    {
        var normalized = RoadmapPolicy.NormalizeTitle(title);

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa dòng để đọc đúng tên trước khi sửa và không bị lần đổi cấu trúc chen giữa gây lệch before.
        var current = await db.LockRoadmapAsync(userId, roadmapId, cancellationToken);
        if (current is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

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

        var tree = await db.LockRoadmapTreeAsync(userId, roadmapId, cancellationToken);
        if (tree is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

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
        if (tree.WeekIds.Count > 0)
        {
            await db.Weeks
                .Where(w => tree.WeekIds.Contains(w.Id) && w.RoadmapId == roadmapId && w.UserId == userId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(w => w.DeletedAt, now)
                    .SetProperty(w => w.DeletedBatchId, batchId), cancellationToken);
        }

        if (tree.ItemIds.Count > 0)
        {
            await db.Items
                .Where(i => tree.ItemIds.Contains(i.Id) && i.RoadmapId == roadmapId && i.UserId == userId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.DeletedAt, now)
                    .SetProperty(i => i.DeletedBatchId, batchId)
                    .SetProperty(i => i.MovedBatchId, (Guid?)null)
                    .SetProperty(i => i.PrevWeekId, (Guid?)null)
                    .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);
        }

        // Xóa mềm mục xong mới gỡ liên kết ghi chú/lỗi trong cùng transaction và cùng mã lô (FR-13, TC-163).
        var unlinkedNotes = await noteUnlinker.UnlinkItemsAsync(userId, tree.ItemIds, batchId, now, cancellationToken);
        var unlinkedErrorLogs = await errorLogUnlinker.UnlinkItemsAsync(userId, tree.ItemIds, batchId, now, cancellationToken);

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
}
