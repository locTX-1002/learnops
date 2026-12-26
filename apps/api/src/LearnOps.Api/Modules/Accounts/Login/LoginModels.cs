namespace LearnOps.Api.Modules.Accounts.Login;

public sealed record LoginRequest(
    string? Email,
    string? Password,
    string? TurnstileToken,
    string? UserAgent);

public sealed record LoginUserResponse(
    Guid Id,
    string Email,
    string DisplayName,
    string UiLanguage,
    string UiTheme);

public sealed record LoginResponse(
    Guid SessionId,
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt,
    LoginUserResponse User);

public enum LoginFailureKind
{
    None,
    Locked,
    TurnstileRequired,
    InvalidCredentials,
}

public sealed record LoginResult(
    LoginResponse? Response,
    LoginFailureKind Failure,
    bool TurnstileRequired,
    int? RetryAfterSeconds)
{
    public bool Succeeded => Response is not null;

    public static LoginResult Ok(LoginResponse response) => new(response, LoginFailureKind.None, false, null);

    public static LoginResult Locked(int retryAfterSeconds) => new(null, LoginFailureKind.Locked, false, retryAfterSeconds);

    public static LoginResult RequireTurnstile() => new(null, LoginFailureKind.TurnstileRequired, true, null);

    public static LoginResult InvalidCredentials(bool turnstileRequired) =>
        new(null, LoginFailureKind.InvalidCredentials, turnstileRequired, null);
}
