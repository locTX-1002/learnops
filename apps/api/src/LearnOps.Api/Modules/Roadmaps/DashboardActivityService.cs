using System.Globalization;
using LearnOps.Api.Common.Time;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Gom số lượt hoàn thành bài học, ôn thẻ và chơi màn chơi theo ngày học (mốc 4h sáng theo múi giờ IANA) cho bản đồ hoạt động (API #76).</summary>
public sealed class DashboardActivityService(
    LearnOpsDbContext db,
    IReviewActivityReader reviewActivityReader,
    TimeProvider time)
{
    public const int DefaultDays = 90;
    public const int MinDays = 7;
    public const int MaxDays = 180;

    public async Task<DashboardActivityResponse> GetAsync(
        Guid userId,
        int days,
        TimeZoneInfo zone,
        string ianaId,
        CancellationToken cancellationToken = default)
    {
        var dayCount = Math.Clamp(days, MinDays, MaxDays);
        var nowUtc = time.GetUtcNow();
        var todayWindow = StudyDay.GetStudyDayWindow(nowUtc, zone, ianaId);
        var endDate = todayWindow.StudyDate;
        var startDate = endDate.AddDays(-(dayCount - 1));
        var startUtc = StudyDay.ResolveLocalDayStartUtc(startDate, zone);
        var endUtc = todayWindow.EndUtc;

        // Chạy tuần tự vì các truy vấn dùng chung DbContext scoped của request.
        var lessonTimestamps = await db.Items.AsNoTracking()
            .Where(i => i.UserId == userId
                && i.Status == ItemStatus.Done
                && i.CompletedAt != null
                && i.CompletedAt >= startUtc
                && i.CompletedAt < endUtc
                && db.Weeks.Any(w => w.Id == i.WeekId && db.Roadmaps.Any(r => r.Id == w.RoadmapId)))
            .Select(i => i.CompletedAt!.Value)
            .ToListAsync(cancellationToken);

        var reviewTimestamps = await reviewActivityReader.GetReviewedTimestampsAsync(
            userId, startUtc, endUtc, cancellationToken);

        var playTimestamps = await db.ItemPlays.AsNoTracking()
            .Where(p => p.UserId == userId
                && p.FinishedAt >= startUtc
                && p.FinishedAt < endUtc
                && db.Items.Any(i => i.Id == p.ItemId
                    && i.UserId == userId
                    && db.Weeks.Any(w => w.Id == i.WeekId && db.Roadmaps.Any(r => r.Id == w.RoadmapId))))
            .Select(p => p.FinishedAt)
            .ToListAsync(cancellationToken);

        return BuildResponse(startDate, endDate, ianaId, zone, lessonTimestamps, reviewTimestamps, playTimestamps);
    }

    public static DashboardActivityResponse BuildResponse(
        DateOnly startDate,
        DateOnly endDate,
        string ianaId,
        TimeZoneInfo zone,
        IReadOnlyList<DateTimeOffset> lessonTimestamps,
        IReadOnlyList<DateTimeOffset> reviewTimestamps,
        IReadOnlyList<DateTimeOffset> playTimestamps)
    {
        var dayCount = endDate.DayNumber - startDate.DayNumber + 1;
        var lessons = new int[dayCount];
        var reviews = new int[dayCount];
        var plays = new int[dayCount];

        AddCounts(lessons, startDate, dayCount, zone, lessonTimestamps);
        AddCounts(reviews, startDate, dayCount, zone, reviewTimestamps);
        AddCounts(plays, startDate, dayCount, zone, playTimestamps);

        var dayItems = new DashboardActivityDayResponse[dayCount];
        var totalActions = 0;
        var activeDays = 0;
        var longestStreak = 0;
        var run = 0;

        for (var i = 0; i < dayCount; i++)
        {
            var date = startDate.AddDays(i);
            var count = lessons[i] + reviews[i] + plays[i];
            totalActions += count;

            if (count > 0)
            {
                activeDays++;
                run++;
                if (run > longestStreak)
                {
                    longestStreak = run;
                }
            }
            else
            {
                run = 0;
            }

            dayItems[i] = new DashboardActivityDayResponse(
                date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                count,
                lessons[i],
                reviews[i],
                plays[i]);
        }

        // Nếu hôm nay chưa học nhưng hôm qua có học thì giữ chuỗi (tránh mất streak vào sáng sớm).
        var currentStreak = 0;
        var cursor = dayCount - 1;
        if (cursor >= 0 && dayItems[cursor].Count == 0 && cursor - 1 >= 0 && dayItems[cursor - 1].Count > 0)
        {
            cursor--;
        }

        while (cursor >= 0 && dayItems[cursor].Count > 0)
        {
            currentStreak++;
            cursor--;
        }

        return new DashboardActivityResponse(
            ianaId,
            startDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            endDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            totalActions,
            activeDays,
            currentStreak,
            longestStreak,
            dayItems);
    }

    private static void AddCounts(
        int[] buckets,
        DateOnly startDate,
        int dayCount,
        TimeZoneInfo zone,
        IReadOnlyList<DateTimeOffset> timestamps)
    {
        foreach (var ts in timestamps)
        {
            var index = StudyDay.GetStudyDate(ts, zone).DayNumber - startDate.DayNumber;
            if ((uint)index < (uint)dayCount)
            {
                buckets[index]++;
            }
        }
    }
}
