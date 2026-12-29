namespace LearnOps.Api.Modules.Platform.Contracts;

public sealed record StudyDayCount(string Date, int Count);

public sealed record StudyActivitySummary(
    int CurrentStreakDays,
    int LongestStreakDays,
    int ActiveDaysLast84Days,
    int ActionsLast7Days,
    IReadOnlyList<StudyDayCount> Days);

/// <summary>Tổng hợp chuỗi ngày học và mật độ hoạt động 84 ngày từ nhật ký hoạt động (chỉ đọc).</summary>
public interface IStudyActivityReader
{
    Task<StudyActivitySummary> GetSummaryAsync(
        Guid userId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default);
}
