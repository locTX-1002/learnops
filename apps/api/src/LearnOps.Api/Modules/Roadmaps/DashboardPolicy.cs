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

    public static string DetermineWeekState(int doneCount, int totalCount, bool isCurrentWeek)
    {
        if (totalCount <= 0)
        {
            return WeekStateEmpty;
        }

        // Tuần xong hết luôn là done, kể cả khi đứng sau tuần hiện tại.
        if (doneCount == totalCount)
        {
            return WeekStateDone;
        }

        return isCurrentWeek ? WeekStateCurrent : WeekStateTodo;
    }
}
