using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Gom toàn bộ dữ liệu trang Tổng quan với số câu SQL cố định, không tăng theo số lộ trình (FR-03, BR-21, BR-44, NFR-02).</summary>
public sealed class DashboardService(
    LearnOpsDbContext db,
    INoteItemCounter noteCounter,
    IErrorLogItemCounter errorLogItemCounter,
    IErrorLogRecentCounter errorLogRecentCounter,
    TimeProvider time)
{
    public async Task<DashboardResponse> GetAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var windowStartUtc = DashboardPolicy.GetErrorLogWindowStartUtc(time.GetUtcNow());
        var errorLogsLast7Days = await errorLogRecentCounter.CountSinceAsync(userId, windowStartUtc, cancellationToken);

        var roadmaps = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId)
            .OrderByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new { r.Id, r.Title })
            .ToListAsync(cancellationToken);

        if (roadmaps.Count == 0)
        {
            return new DashboardResponse([], errorLogsLast7Days);
        }

        var roadmapIds = roadmaps.Select(r => r.Id).ToArray();
        var weeks = await db.Weeks.AsNoTracking()
            .Where(w => w.UserId == userId && roadmapIds.Contains(w.RoadmapId))
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new { w.Id, w.RoadmapId, w.Position, w.Name })
            .ToListAsync(cancellationToken);

        if (weeks.Count == 0)
        {
            var emptyRoadmaps = roadmaps
                .Select(r => new DashboardRoadmapResponse(r.Id, r.Title, null, 0, 0, null, []))
                .ToList();
            return new DashboardResponse(emptyRoadmaps, errorLogsLast7Days);
        }

        var weekIds = weeks.Select(w => w.Id).ToArray();
        // Lọc theo danh sách tuần còn sống để loại luôn mục thuộc tuần hoặc lộ trình đã nằm trong thùng rác (BR-19).
        var items = await db.Items.AsNoTracking()
            .Where(i => i.UserId == userId && weekIds.Contains(i.WeekId))
            .OrderBy(i => i.Position)
            .ThenBy(i => i.Id)
            .Select(i => new { i.Id, i.WeekId, i.Title, i.Status, i.RowVersion })
            .ToListAsync(cancellationToken);

        var weeksByRoadmap = weeks.ToLookup(w => w.RoadmapId);
        var itemsByWeek = items.ToLookup(i => i.WeekId);

        var homeworks = await db.GetWeekHomeworksAsync(userId, weekIds, cancellationToken);

        var currentWeekByRoadmap = new Dictionary<Guid, Guid>();
        var currentWeekItemIds = new List<Guid>();

        foreach (var roadmap in roadmaps)
        {
            // Nộp hết bài tập mà còn mục bỏ qua thì quay lại tuần đầu tiên còn mục chưa xong.
            var roadmapWeeks = weeksByRoadmap[roadmap.Id];
            var current = roadmapWeeks.FirstOrDefault(week => !DashboardPolicy.IsWeekPassed(
                    itemsByWeek[week.Id].Count(i => i.Status == ItemStatus.Done),
                    itemsByWeek[week.Id].Count(),
                    homeworks.GetValueOrDefault(week.Id)))
                ?? roadmapWeeks.FirstOrDefault(week => itemsByWeek[week.Id].Any(i => i.Status != ItemStatus.Done));
            if (current is not null)
            {
                currentWeekByRoadmap[roadmap.Id] = current.Id;
                currentWeekItemIds.AddRange(itemsByWeek[current.Id].Select(i => i.Id));
            }
        }

        // Gọi tuần tự vì hai counter dùng chung DbContext scoped của request.
        IReadOnlyDictionary<Guid, int> noteCounts = new Dictionary<Guid, int>();
        IReadOnlyDictionary<Guid, int> errorLogCounts = new Dictionary<Guid, int>();
        if (currentWeekItemIds.Count > 0)
        {
            var ids = currentWeekItemIds.ToArray();
            noteCounts = await noteCounter.CountByItemsAsync(userId, ids, cancellationToken);
            errorLogCounts = await errorLogItemCounter.CountByItemsAsync(userId, ids, cancellationToken);
        }

        var roadmapResponses = new List<DashboardRoadmapResponse>(roadmaps.Count);
        foreach (var roadmap in roadmaps)
        {
            var roadmapWeeks = weeksByRoadmap[roadmap.Id];
            var hasCurrentWeek = currentWeekByRoadmap.TryGetValue(roadmap.Id, out var currentWeekId);
            var weekResponses = new List<DashboardWeekResponse>();
            DashboardCurrentWeekResponse? currentWeekResponse = null;
            var totalDone = 0;
            var totalItems = 0;

            foreach (var week in roadmapWeeks)
            {
                var weekItems = itemsByWeek[week.Id].ToList();
                var weekDone = weekItems.Count(i => i.Status == ItemStatus.Done);
                var isCurrent = hasCurrentWeek && currentWeekId == week.Id;

                totalDone += weekDone;
                totalItems += weekItems.Count;

                weekResponses.Add(new DashboardWeekResponse(
                    week.Id,
                    week.Position,
                    week.Name,
                    DashboardPolicy.DetermineWeekState(weekDone, weekItems.Count, isCurrent, homeworks.GetValueOrDefault(week.Id)),
                    RoadmapProgress.CalculatePercent(weekDone, weekItems.Count),
                    weekDone,
                    weekItems.Count));

                if (isCurrent)
                {
                    var currentItems = weekItems
                        .Select(i => new DashboardCurrentWeekItemResponse(
                            i.Id,
                            i.Title,
                            RoadmapPolicy.FormatItemStatus(i.Status),
                            i.RowVersion,
                            noteCounts.GetValueOrDefault(i.Id),
                            errorLogCounts.GetValueOrDefault(i.Id)))
                        .ToList();

                    currentWeekResponse = new DashboardCurrentWeekResponse(
                        week.Id, week.Position, week.Name, homeworks.GetValueOrDefault(week.Id), currentItems);
                }
            }

            roadmapResponses.Add(new DashboardRoadmapResponse(
                roadmap.Id,
                roadmap.Title,
                RoadmapProgress.CalculatePercent(totalDone, totalItems),
                totalDone,
                totalItems,
                currentWeekResponse,
                weekResponses));
        }

        return new DashboardResponse(roadmapResponses, errorLogsLast7Days);
    }
}
