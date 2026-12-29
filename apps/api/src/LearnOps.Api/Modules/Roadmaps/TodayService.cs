using System.Globalization;
using LearnOps.Api.Common.Time;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Contracts;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Gom ba việc hôm nay và tiến độ mục tiêu ngày trong một lần gọi API, không N+1 (FR-21, BR-69..BR-71, NFR-02).</summary>
public sealed class TodayService(
    LearnOpsDbContext db,
    IUserDailyGoalReader dailyGoalReader,
    ITodayReviewReader reviewReader,
    IOldErrorLogReader oldErrorReader,
    TimeProvider time)
{
    public async Task<TodayResponse?> GetAsync(
        Guid userId,
        TimeZoneInfo zone,
        string ianaId,
        CancellationToken cancellationToken = default)
    {
        var dailyGoal = await dailyGoalReader.GetDailyGoalAsync(userId, cancellationToken);
        if (dailyGoal is null)
        {
            return null;
        }

        var nowUtc = time.GetUtcNow();
        var window = StudyDay.GetStudyDayWindow(nowUtc, zone, ianaId);

        // Chạy tuần tự vì mọi truy vấn dùng chung DbContext scoped của request.
        var itemsDone = await db.Items.AsNoTracking()
            .CountAsync(
                i => i.UserId == userId
                    && i.Status == ItemStatus.Done
                    && i.CompletedAt != null
                    && i.CompletedAt >= window.StartUtc
                    && i.CompletedAt < window.EndUtc
                    && db.Weeks.Any(w => w.Id == i.WeekId && db.Roadmaps.Any(r => r.Id == w.RoadmapId)),
                cancellationToken);

        var homeworksSubmitted = await db.Homeworks.AsNoTracking()
            .CountAsync(
                h => h.UserId == userId
                    && h.SubmittedAt != null
                    && h.SubmittedAt >= window.StartUtc
                    && h.SubmittedAt < window.EndUtc
                    && db.Weeks.Any(w => w.Id == h.WeekId && db.Roadmaps.Any(r => r.Id == w.RoadmapId)),
                cancellationToken);

        var continueTask = await FindContinueTaskAsync(userId, itemsDone + homeworksSubmitted > 0, cancellationToken);

        var reviewSnapshot = await reviewReader.GetTodaySnapshotAsync(
            userId, nowUtc, window.StartUtc, window.EndUtc, cancellationToken);
        var reviewTask = reviewSnapshot.DueCount > 0
            ? new TodayReviewTaskResponse(
                reviewSnapshot.DueCount,
                reviewSnapshot.FirstDueTitle,
                DoneToday: reviewSnapshot.ReviewedTodayCount > 0)
            : null;

        var oldError = await oldErrorReader.FindOldestToRevisitAsync(userId, window.StartUtc, cancellationToken);
        var oldErrorTask = oldError is not null
            ? new TodayOldErrorTaskResponse(
                oldError.Id,
                oldError.Symptom,
                oldError.CreatedAt,
                DoneToday: oldError.UpdatedAt >= window.StartUtc
                    || reviewSnapshot.ReviewedErrorLogIdsToday.Contains(oldError.Id))
            : null;

        var completedCount = itemsDone + homeworksSubmitted + reviewSnapshot.ReviewedTodayCount;
        var goalReached = completedCount >= dailyGoal.Value;

        return new TodayResponse(
            window.StudyDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            window.Timezone,
            window.StartUtc,
            window.EndUtc,
            dailyGoal.Value,
            new TodayProgressResponse(
                completedCount,
                itemsDone,
                homeworksSubmitted,
                reviewSnapshot.ReviewedTodayCount,
                goalReached),
            new TodayTasksResponse(reviewTask, continueTask, oldErrorTask));
    }

    private async Task<TodayContinueTaskResponse?> FindContinueTaskAsync(
        Guid userId,
        bool doneToday,
        CancellationToken cancellationToken)
    {
        var roadmaps = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId && r.PausedAt == null)
            .OrderByDescending(r => r.UpdatedAt)
            .ThenByDescending(r => r.Id)
            .Select(r => new { r.Id, r.Title })
            .ToListAsync(cancellationToken);

        if (roadmaps.Count == 0)
        {
            return null;
        }

        var outlines = await db.GetRoadmapOutlinesAsync(userId, [.. roadmaps.Select(r => r.Id)], cancellationToken);
        foreach (var roadmap in roadmaps)
        {
            if (outlines.TryGetValue(roadmap.Id, out var outline) && outline.NextStep is { } step)
            {
                return new TodayContinueTaskResponse(
                    step.Type,
                    step.Id,
                    step.Title,
                    roadmap.Id,
                    roadmap.Title,
                    step.WeekPosition,
                    doneToday);
            }
        }

        return null;
    }
}
