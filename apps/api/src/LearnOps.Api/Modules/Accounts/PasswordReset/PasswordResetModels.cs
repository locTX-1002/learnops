using LearnOps.Api.Modules.Accounts.Login;

namespace LearnOps.Api.Modules.Accounts.PasswordReset;

public sealed record PasswordResetApiRequest(
    string? Email,
    string? TurnstileToken);

public enum PasswordResetRequestFailureKind
{
    None,
    TurnstileRequired,
    EmailQuotaExhausted,
}

public sealed record PasswordResetRequestResult(
    PasswordResetRequestFailureKind Failure,
    int? RetryAfterSeconds = null)
{
    public static PasswordResetRequestResult Accepted() =>
        new(PasswordResetRequestFailureKind.None);

    public static PasswordResetRequestResult TurnstileRequired() =>
        new(PasswordResetRequestFailureKind.TurnstileRequired);

    public static PasswordResetRequestResult EmailQuotaExhausted(int retryAfterSeconds) =>
        new(PasswordResetRequestFailureKind.EmailQuotaExhausted, retryAfterSeconds);
}

public sealed record PasswordResetLinkCheckResponse(
    string Email,
    DateTimeOffset ExpiresAt);

public enum PasswordResetLinkCheckFailureKind
{
    None,
    LinkExpired,
}

public sealed record PasswordResetLinkCheckResult(
    PasswordResetLinkCheckResponse? Response,
    PasswordResetLinkCheckFailureKind Failure)
{
    public static PasswordResetLinkCheckResult Ok(PasswordResetLinkCheckResponse response) =>
        new(response, PasswordResetLinkCheckFailureKind.None);

    public static PasswordResetLinkCheckResult LinkExpired() =>
        new(null, PasswordResetLinkCheckFailureKind.LinkExpired);
}

public sealed record CompletePasswordResetRequest(
    string? Token,
    string? Password,
    string? UserAgent);

public enum CompletePasswordResetFailureKind
{
    None,
    LinkExpired,
    PasswordPwned,
}

public sealed record CompletePasswordResetResult(
    LoginResponse? Response,
    CompletePasswordResetFailureKind Failure)
{
    public static CompletePasswordResetResult Ok(LoginResponse response) =>
        new(response, CompletePasswordResetFailureKind.None);

    public static CompletePasswordResetResult LinkExpired() =>
        new(null, CompletePasswordResetFailureKind.LinkExpired);

    public static CompletePasswordResetResult PasswordPwned() =>
        new(null, CompletePasswordResetFailureKind.PasswordPwned);
}
