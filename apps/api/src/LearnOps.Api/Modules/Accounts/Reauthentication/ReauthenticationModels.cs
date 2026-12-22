namespace LearnOps.Api.Modules.Accounts.Reauthentication;

public sealed record ReauthenticateRequest(string? Password);

public enum ReauthenticateFailureKind
{
    None,
    Unauthenticated,
    Locked,
    InvalidCredentials,
}

public sealed record ReauthenticateResult(ReauthenticateFailureKind Failure, int? RetryAfterSeconds = null)
{
    public static ReauthenticateResult Ok() => new(ReauthenticateFailureKind.None);

    public static ReauthenticateResult Unauthenticated() => new(ReauthenticateFailureKind.Unauthenticated);

    public static ReauthenticateResult Locked(int retryAfterSeconds) => new(ReauthenticateFailureKind.Locked, retryAfterSeconds);

    public static ReauthenticateResult InvalidCredentials() => new(ReauthenticateFailureKind.InvalidCredentials);
}
