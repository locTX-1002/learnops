using System.Net;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Platform;

public enum EmailKind
{
    SignupLink,
    ResetPassword,
    AlreadyRegistered,
    NewDevice,
    TokenReuseAlert,
    DeletionScheduled,
}

public enum EmailStatus
{
    Queued,
    Sending,
    Sent,
    Failed,
    Deferred,
    Expired,
}

/// <summary>
/// Một email chờ gửi, ghi cùng transaction với nghiệp vụ (BR-29, ADR-0006).
/// Không bao giờ chứa token, link hay mã: những thứ đó tạo lúc gửi.
/// </summary>
public sealed class OutboxEmail
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public Guid? UserId { get; init; }

    public required string ToEmail { get; init; }

    public required EmailKind Kind { get; init; }

    /// <summary>1 = đăng ký, đặt lại mật khẩu; 2 = cảnh báo; 3 = thông báo.</summary>
    public required short Priority { get; init; }

    public required UiLanguage Language { get; init; }

    public IPAddress? RequestIp { get; init; }

    public EmailStatus Status { get; set; }

    public DateTimeOffset? ClaimedUntil { get; set; }

    /// <summary>JSON dữ liệu hiển thị (tên trình duyệt, thời điểm...).</summary>
    public string? Payload { get; init; }

    public required DateTimeOffset ExpiresAt { get; init; }

    public string? LastError { get; set; }

    public required DateTimeOffset ScheduledFor { get; set; }

    public DateTimeOffset? SentAt { get; set; }

    public int Attempts { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }
}
