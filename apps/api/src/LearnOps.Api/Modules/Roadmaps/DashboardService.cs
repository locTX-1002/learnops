using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Gom toàn bộ dữ liệu trang Tổng quan với số câu SQL cố định, không tăng theo số lộ trình (FR-03, BR-21, BR-44, NFR-02).</summary>
public sealed class DashboardService(
    LearnOpsDbContext db,
    INoteItemCounter noteCounter,
    IErrorLogItemCounter errorLogItemCounter,
    IErrorLogRecentCounter errorLogRecentCounter,
    IStudyActivityReader studyActivityReader,
    TimeProvider time)
{
    public async Task<DashboardResponse> GetAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var windowStartUtc = DashboardPolicy.GetErrorLogWindowStartUtc(now);
        var errorLogsLast7Days = await errorLogRecentCounter.CountSinceAsync(userId, windowStartUtc, cancellationToken);
        var summary = await studyActivityReader.GetSummaryAsync(userId, now, cancellationToken);
        var studyActivity = new DashboardStudyActivityResponse(
            summary.CurrentStreakDays,
            summary.LongestStreakDays,
            summary.ActiveDaysLast84Days,
            summary.ActionsLast7Days,
            summary.Days.Select(d => new DashboardStudyDayResponse(d.Date, d.Count)).ToList());

        // Khóa tạm dừng rời Tổng quan nhưng vẫn còn ở trang Khóa học (BR-58).
        var roadmaps = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId && r.PausedAt == null)
            .OrderByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new { r.Id, r.Title, r.TemplateId })
            .ToListAsync(cancellationToken);

        if (roadmaps.Count == 0)
        {
            return new DashboardResponse([], errorLogsLast7Days, studyActivity);
        }

        var outlines = await db.GetRoadmapOutlinesAsync(userId, [.. roadmaps.Select(r => r.Id)], cancellationToken);
        var currentItemIds = outlines.Values
            .SelectMany(outline => outline.CurrentWeek?.Items ?? [])
            .Select(i => i.Id)
            .ToArray();

        // Gọi tuần tự vì hai counter dùng chung DbContext scoped của request.
        IReadOnlyDictionary<Guid, int> noteCounts = new Dictionary<Guid, int>();
        IReadOnlyDictionary<Guid, int> errorLogCounts = new Dictionary<Guid, int>();
        if (currentItemIds.Length > 0)
        {
            noteCounts = await noteCounter.CountByItemsAsync(userId, currentItemIds, cancellationToken);
            errorLogCounts = await errorLogItemCounter.CountByItemsAsync(userId, currentItemIds, cancellationToken);
        }

        var responses = roadmaps.Select(roadmap =>
        {
            var outline = outlines.GetValueOrDefault(roadmap.Id, RoadmapOutline.Empty);
            return new DashboardRoadmapResponse(
                roadmap.Id,
                roadmap.Title,
                RoadmapProgress.CalculatePercent(outline.DoneCount, outline.TotalCount),
                outline.DoneCount,
                outline.TotalCount,
                roadmap.TemplateId,
                outline.Status(pausedAt: null),
                outline.NextStep,
                outline.CurrentWeek is { } current ? ToCurrentWeek(current, noteCounts, errorLogCounts) : null,
                [.. outline.Weeks.Select(week => ToWeek(week, isCurrent: week == outline.CurrentWeek))]);
        });

        return new DashboardResponse([.. responses], errorLogsLast7Days, studyActivity);
    }

    private static DashboardWeekResponse ToWeek(OutlineWeek week, bool isCurrent) => new(
        week.Id,
        week.Position,
        week.Name,
        DashboardPolicy.DetermineWeekState(week.DoneCount, week.Items.Count, isCurrent, week.Homework),
        RoadmapProgress.CalculatePercent(week.DoneCount, week.Items.Count),
        week.DoneCount,
        week.Items.Count);

    private static DashboardCurrentWeekResponse ToCurrentWeek(
        OutlineWeek week, IReadOnlyDictionary<Guid, int> noteCounts, IReadOnlyDictionary<Guid, int> errorLogCounts) => new(
        week.Id,
        week.Position,
        week.Name,
        week.Homework,
        [.. week.Items.Select(i => new DashboardCurrentWeekItemResponse(
            i.Id,
            i.Title,
            RoadmapPolicy.FormatItemStatus(i.Status),
            i.RowVersion,
            noteCounts.GetValueOrDefault(i.Id),
            errorLogCounts.GetValueOrDefault(i.Id)))]);
}
