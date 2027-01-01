using System.Globalization;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform;

/// <summary>Tính chuỗi ngày học và bản đồ hoạt động 12 tuần. Ngày tính theo giờ Việt Nam (BR-44).</summary>
public sealed class StudyActivityReader(LearnOpsDbContext db) : IStudyActivityReader
{
    public const int WindowDays = 84;
    public const int RecentDays = 7;

    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    private static readonly ActivityAction[] ConstructiveActions =
    [
        ActivityAction.Created,
        ActivityAction.Updated,
        ActivityAction.StatusChanged,
        ActivityAction.Moved,
        ActivityAction.ReviewCompleted, // BR-68
    ];

    public async Task<StudyActivitySummary> GetSummaryAsync(
        Guid userId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default)
    {
        var today = DateOnly.FromDateTime(nowUtc.ToOffset(VietnamOffset).DateTime);
        var windowStartDate = today.AddDays(-(WindowDays - 1));
        var recentStartDate = today.AddDays(-(RecentDays - 1));
        var windowStartUtc = new DateTimeOffset(windowStartDate.ToDateTime(TimeOnly.MinValue), VietnamOffset).ToUniversalTime();

        var timestamps = await db.ActivityLogs.AsNoTracking()
            .Where(a => a.UserId == userId
                && a.OccurredAt >= windowStartUtc
                && a.OccurredAt <= nowUtc
                && ConstructiveActions.Contains(a.Action))
            .Select(a => a.OccurredAt)
            .ToListAsync(cancellationToken);

        var countsByDay = new Dictionary<DateOnly, int>();
        foreach (var ts in timestamps)
        {
            var day = DateOnly.FromDateTime(ts.ToOffset(VietnamOffset).DateTime);
            countsByDay[day] = countsByDay.GetValueOrDefault(day) + 1;
        }

        var days = countsByDay
            .OrderBy(pair => pair.Key)
            .Select(pair => new StudyDayCount(pair.Key.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), pair.Value))
            .ToList();

        var actionsLast7Days = countsByDay
            .Where(pair => pair.Key >= recentStartDate)
            .Sum(pair => pair.Value);

        var currentStreak = 0;
        var cursor = countsByDay.ContainsKey(today) ? today : today.AddDays(-1);
        while (cursor >= windowStartDate && countsByDay.ContainsKey(cursor))
        {
            currentStreak++;
            cursor = cursor.AddDays(-1);
        }

        var longestStreak = 0;
        var run = 0;
        for (var d = windowStartDate; d <= today; d = d.AddDays(1))
        {
            if (countsByDay.ContainsKey(d))
            {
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
        }

        return new StudyActivitySummary(
            currentStreak,
            longestStreak,
            countsByDay.Count,
            actionsLast7Days,
            days);
    }
}
