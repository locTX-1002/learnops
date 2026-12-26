using LearnOps.Api.Modules.Accounts.Login;

namespace LearnOps.Api.Modules.Accounts.Signup;

public sealed record SignupApiRequest(
    string? Email,
    string? TurnstileToken,
    string? Language);

public sealed record SignupResponse(
    DateTimeOffset CodeExpiresAt,
    DateTimeOffset ResendAvailableAt);

public enum SignupFailureKind
{
    None,
    TurnstileRequired,
    SignupClosed,
    EmailQuotaExhausted,
}

public sealed record SignupResult(
    SignupResponse? Response,
    SignupFailureKind Failure,
    int? RetryAfterSeconds = null)
{
    public static SignupResult Accepted(SignupResponse response) =>
        new(response, SignupFailureKind.None);

    public static SignupResult TurnstileRequired() =>
        new(null, SignupFailureKind.TurnstileRequired);

    public static SignupResult SignupClosed() =>
        new(null, SignupFailureKind.SignupClosed);

    public static SignupResult EmailQuotaExhausted(int retryAfterSeconds) =>
        new(null, SignupFailureKind.EmailQuotaExhausted, retryAfterSeconds);
}

public sealed record SignupLinkCheckResponse(
    string Email,
    DateTimeOffset ExpiresAt);

public enum SignupLinkCheckFailureKind
{
    None,
    LinkExpired,
    AlreadyRegistered,
}

public sealed record SignupLinkCheckResult(
    SignupLinkCheckResponse? Response,
    SignupLinkCheckFailureKind Failure)
{
    public static SignupLinkCheckResult Ok(SignupLinkCheckResponse response) =>
        new(response, SignupLinkCheckFailureKind.None);

    public static SignupLinkCheckResult LinkExpired() =>
        new(null, SignupLinkCheckFailureKind.LinkExpired);

    public static SignupLinkCheckResult AlreadyRegistered() =>
        new(null, SignupLinkCheckFailureKind.AlreadyRegistered);
}

public sealed record VerifyCodeRequest(
    string? Email,
    string? Code);

public sealed record VerifyCodeResponse(
    string CompletionToken,
    DateTimeOffset ExpiresAt);

public enum VerifyCodeFailureKind
{
    None,
    LinkExpired,
    InvalidCode,
    Locked,
}

public sealed record VerifyCodeResult(
    VerifyCodeResponse? Response,
    VerifyCodeFailureKind Failure,
    int? AttemptsLeft = null,
    int? RetryAfterSeconds = null)
{
    public static VerifyCodeResult Ok(VerifyCodeResponse response) =>
        new(response, VerifyCodeFailureKind.None);

    public static VerifyCodeResult LinkExpired() =>
        new(null, VerifyCodeFailureKind.LinkExpired);

    public static VerifyCodeResult InvalidCode(int attemptsLeft) =>
        new(null, VerifyCodeFailureKind.InvalidCode, AttemptsLeft: attemptsLeft);

    public static VerifyCodeResult Locked(int retryAfterSeconds) =>
        new(null, VerifyCodeFailureKind.Locked, RetryAfterSeconds: retryAfterSeconds);
}

public sealed record CompleteSignupRequest(
    string? LinkToken,
    string? CompletionToken,
    string? DisplayName,
    string? Password,
    string? UserAgent);

public enum CompleteSignupFailureKind
{
    None,
    LinkExpired,
    PasswordPwned,
    AlreadyRegistered,
    SignupClosed,
}

public sealed record CompleteSignupResult(
    LoginResponse? Response,
    CompleteSignupFailureKind Failure)
{
    public static CompleteSignupResult Created(LoginResponse response) =>
        new(response, CompleteSignupFailureKind.None);

    public static CompleteSignupResult LinkExpired() =>
        new(null, CompleteSignupFailureKind.LinkExpired);

    public static CompleteSignupResult PasswordPwned() =>
        new(null, CompleteSignupFailureKind.PasswordPwned);

    public static CompleteSignupResult AlreadyRegistered() =>
        new(null, CompleteSignupFailureKind.AlreadyRegistered);

    public static CompleteSignupResult SignupClosed() =>
        new(null, CompleteSignupFailureKind.SignupClosed);
}
