using System.Net;

namespace LearnOps.Api.Modules.Accounts;

public enum SessionRevokeReason
{
    Logout,
    LogoutOthers,
    PasswordChanged,
    TokenReuse,
    AccountDeletion,
    Remote,
}

/// <summary>Một lần đăng nhập trên một trình duyệt (BR-17).</summary>
public sealed class Session
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required DateTimeOffset AuthTime { get; set; }

    public required DateTimeOffset LastSeenAt { get; set; }

    public required DateTimeOffset AbsoluteExpiresAt { get; init; }

    public string? UserAgent { get; init; }

    public IPAddress? Ip { get; init; }

    public DateTimeOffset? RevokedAt { get; set; }

    public SessionRevokeReason? RevokeReason { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }
}
