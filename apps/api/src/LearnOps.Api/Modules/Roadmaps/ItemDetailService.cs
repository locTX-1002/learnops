using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đọc chi tiết mục học kèm ghi chú và bản ghi lỗi gắn vào (FR-03, FR-04, TC-170).</summary>
public sealed class ItemDetailService(
    LearnOpsDbContext db,
    IItemNotesReader notesReader,
    IItemErrorLogsReader errorLogsReader,
    PlayService plays,
    RoadmapTemplateCatalog templateCatalog)
{
    public async Task<ItemDetailResponse?> GetDetailAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        // Query filter tự bỏ item/week/roadmap đã xóa; Join tường minh đảm bảo mục thuộc tuần và lộ trình còn sống.
        var item = await (
            from i in db.Items.AsNoTracking()
            join w in db.Weeks.AsNoTracking() on i.WeekId equals w.Id
            join r in db.Roadmaps.AsNoTracking() on i.RoadmapId equals r.Id
            where i.Id == itemId && i.UserId == userId
            select new
            {
                i.Id,
                i.WeekId,
                i.RoadmapId,
                i.Title,
                i.DescriptionMd,
                i.ResourceUrl,
                i.Status,
                i.RowVersion,
                i.PlayKey,
                r.TemplateId,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (item is null)
        {
            return null;
        }

        var blockingHomeworkId = await db.GetBlockingHomeworkIdAsync(userId, item.RoadmapId, item.WeekId, cancellationToken);
        var place = await BuildPlaceAsync(userId, item.RoadmapId, item.WeekId, item.Id, cancellationToken);

        var effectivePlayKey = item.PlayKey ?? templateCatalog.ResolvePlayKey(item.TemplateId, item.Title);
        var lastPlay = effectivePlayKey is null ? null : await plays.GetLatestAsync(userId, itemId, cancellationToken);

        // Gọi tuần tự vì hai reader dùng chung DbContext scoped của request.
        var notes = await notesReader.ListByItemAsync(userId, itemId, cancellationToken);
        var errorLogs = await errorLogsReader.ListByItemAsync(userId, itemId, cancellationToken);

        return new ItemDetailResponse(
            item.Id,
            item.WeekId,
            item.RoadmapId,
            item.Title,
            item.DescriptionMd,
            item.ResourceUrl,
            RoadmapPolicy.FormatItemStatus(item.Status),
            item.RowVersion,
            blockingHomeworkId,
            notes.Select(n => new ItemNoteResponse(n.Id, n.DisplayTitle)).ToList(),
            errorLogs.Select(e => new ItemErrorLogResponse(e.Id, e.Symptom)).ToList(),
            place,
            effectivePlayKey,
            lastPlay);
    }

    private async Task<LessonPlaceResponse?> BuildPlaceAsync(
        Guid userId,
        Guid roadmapId,
        Guid weekId,
        Guid itemId,
        CancellationToken cancellationToken)
    {
        var weeks = await db.Weeks.AsNoTracking()
            .Where(w => w.UserId == userId && w.RoadmapId == roadmapId)
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new { w.Id, w.Position })
            .ToListAsync(cancellationToken);

        var currentWeek = weeks.FirstOrDefault(w => w.Id == weekId);
        if (currentWeek is null)
        {
            return null;
        }

        var weekIds = weeks.Select(w => w.Id).ToArray();
        var weekItems = await db.Items.AsNoTracking()
            .Where(i => i.UserId == userId && weekIds.Contains(i.WeekId))
            .OrderBy(i => i.Position)
            .ThenBy(i => i.Id)
            .Select(i => new { i.Id, i.WeekId, i.Title })
            .ToListAsync(cancellationToken);

        var itemsByWeek = weekItems.ToLookup(i => i.WeekId);
        var orderedLessons = weeks.SelectMany(w => itemsByWeek[w.Id]).ToList();
        var currentWeekItems = itemsByWeek[weekId].ToList();
        var itemIndex = currentWeekItems.FindIndex(i => i.Id == itemId) + 1;
        if (itemIndex == 0)
        {
            return null;
        }

        var flatIndex = orderedLessons.FindIndex(i => i.Id == itemId);
        var next = flatIndex >= 0 && flatIndex + 1 < orderedLessons.Count
            ? orderedLessons[flatIndex + 1]
            : null;

        Guid? weekHomeworkId = null;
        if (itemIndex == currentWeekItems.Count)
        {
            weekHomeworkId = await db.Homeworks.AsNoTracking()
                .Where(h => h.WeekId == weekId && h.UserId == userId && h.SubmittedAt == null)
                .Select(h => (Guid?)h.Id)
                .FirstOrDefaultAsync(cancellationToken);
        }

        return new LessonPlaceResponse(
            currentWeek.Position,
            itemIndex,
            currentWeekItems.Count,
            next?.Id,
            next?.Title,
            weekHomeworkId);
    }
}
