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
