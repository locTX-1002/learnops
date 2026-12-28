namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Cặp token trả về khi tạo phiên (4b dùng lại) hoặc làm mới token (docs/api/xac-thuc/lam-moi-token.md).</summary>
public sealed record SessionTokens(
    Guid SessionId,
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt);

public sealed record ActiveSessionInfo(
    Guid Id,
    string? UserAgent,
    string? Ip,
    DateTimeOffset CreatedAt,
    DateTimeOffset LastSeenAt,
    bool IsCurrent);

public static class SessionTokenFailure
{
    public const string Expired = "expired";
    public const string Reused = "reused";
}

public sealed record RefreshResult(bool Succeeded, SessionTokens? Tokens, string? FailureReason)
{
    public static RefreshResult Ok(SessionTokens tokens) => new(true, tokens, null);

    public static RefreshResult Fail(string reason) => new(false, null, reason);
}
