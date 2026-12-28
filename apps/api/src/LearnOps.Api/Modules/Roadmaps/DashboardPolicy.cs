namespace LearnOps.Api.Modules.Roadmaps;

public static class DashboardPolicy
{
    public const int ErrorLogWindowDays = 7;
    public const string WeekStateDone = "done";
    public const string WeekStateCurrent = "current";
    public const string WeekStateTodo = "todo";
    public const string WeekStateEmpty = "empty";

    // BR-44: "7 ngày gần nhất" và ngày lịch tính theo giờ Việt Nam (UTC+7), DB luôn lưu UTC.
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public static DateTimeOffset GetErrorLogWindowStartUtc(DateTimeOffset utcNow)
    {
        var vietnamNow = utcNow.ToOffset(VietnamOffset);
        var startOfTodayVietnam = new DateTimeOffset(
            vietnamNow.Year, vietnamNow.Month, vietnamNow.Day, 0, 0, 0, VietnamOffset);

        // Chuyển về UTC để Npgsql chấp nhận tham số timestamptz (yêu cầu offset 0).
        return startOfTodayVietnam.AddDays(-(ErrorLogWindowDays - 1)).ToUniversalTime();
    }

    /// <summary>Có bài tập thì nộp là qua tuần, dù còn mục chưa tích; không có bài tập thì phải xong hết mục (BR-50).</summary>
    public static bool IsWeekPassed(int doneCount, int totalCount, WeekHomeworkResponse? homework) =>
        homework?.IsSubmitted ?? doneCount == totalCount;

    public static string DetermineWeekState(int doneCount, int totalCount, bool isCurrentWeek, WeekHomeworkResponse? homework = null)
    {
        if (totalCount <= 0 && homework is null)
        {
            return WeekStateEmpty;
        }

        // Tuần đã qua luôn là done, kể cả khi đứng sau tuần hiện tại.
        var allDone = doneCount == totalCount && homework is not { IsSubmitted: false };
        if (allDone || (!isCurrentWeek && IsWeekPassed(doneCount, totalCount, homework)))
        {
            return WeekStateDone;
        }

        return isCurrentWeek ? WeekStateCurrent : WeekStateTodo;
    }
}
