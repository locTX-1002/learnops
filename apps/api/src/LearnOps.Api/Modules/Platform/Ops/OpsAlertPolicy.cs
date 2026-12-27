using LearnOps.Api.Modules.Platform.Email;

namespace LearnOps.Api.Modules.Platform.Ops;

public enum OpsIssueKind
{
    JobFailing,
    BackupFailing,
    JobStopped,
    BackupStale,
    DatabaseNearLimit,
    DailyEmailsNearLimit,
    MonthlyEmailsNearLimit,
    EmailsFailed,
}

/// <param name="Value">Con số hiện trong email: số giờ, phần trăm hoặc số email, tùy loại; 0 nếu không cần.</param>
/// <param name="EmailIds">Chỉ cho EmailsFailed: các email được tính, để lần sau không nhắc lại.</param>
public sealed record OpsIssue(OpsIssueKind Kind, long Value = 0, IReadOnlyList<Guid>? EmailIds = null);

/// <summary>Ngưỡng cảnh báo vận hành (NFR-10, ADR-0006).</summary>
public static class OpsAlertPolicy
{
    public const int UsagePercent = 70;

    /// <summary>Neon gói free: 1 GB mỗi nhánh, vượt thì mọi lệnh ghi cần thêm chỗ đều lỗi (tra 27/12/2026).</summary>
    public const long DefaultDatabaseLimitBytes = 1_000_000_000;

    public const int FailuresInARow = 2;

    public static readonly TimeSpan JobMaxSilence = TimeSpan.FromHours(3);

    public static readonly TimeSpan BackupMaxAge = TimeSpan.FromHours(36);

    /// <summary>API kiểm tối đa một lần trong khoảng này, và chỉ khi có request.</summary>
    public static readonly TimeSpan ApiCheckInterval = TimeSpan.FromHours(1);

    /// <summary>Gửi ngay dù hôm nay đã có email gộp, mỗi loại một lần mỗi ngày.</summary>
    public static bool IsUrgent(OpsIssueKind kind) => kind is OpsIssueKind.JobStopped or OpsIssueKind.BackupStale;

    public static bool IsOverUsage(long used, long limit) => used * 100 > limit * UsagePercent;

    /// <summary>"Một email mỗi ngày" tính theo giờ Việt Nam, khác hạn mức gửi tính theo UTC.</summary>
    public static DateTimeOffset StartOfVietnamDay(DateTimeOffset now)
    {
        var local = now.ToOffset(TimeSpan.FromHours(7));
        return new DateTimeOffset(local.Date, local.Offset).ToUniversalTime();
    }

    /// <summary>Chọn vấn đề cần gửi lúc này, dựa trên các loại đã báo trong hôm nay.</summary>
    public static IReadOnlyList<OpsIssue> SelectToSend(IReadOnlyCollection<OpsIssue> found, IReadOnlyCollection<OpsIssueKind> sentToday)
    {
        var digestSent = sentToday.Any(kind => !IsUrgent(kind));
        return [.. found.Where(issue => IsUrgent(issue.Kind) ? !sentToday.Contains(issue.Kind) : !digestSent)];
    }
}
