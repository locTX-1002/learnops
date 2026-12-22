namespace LearnOps.Api.Modules.Accounts.PasswordChange;

public sealed record PasswordChangeRequest(string? CurrentPassword, string? NewPassword);

public enum PasswordChangeFailureKind
{
    None,
    ReauthRequired,
    ValidationFailed,
    Unauthenticated,
    Locked,
    CurrentPasswordIncorrect,
    PasswordPwned,
}

public sealed record PasswordChangeValidation(
    bool CurrentPasswordRequired,
    bool CurrentPasswordTooLong,
    bool NewPasswordInvalidLength);

public sealed record PasswordChangeResult(
    PasswordChangeFailureKind Failure,
    PasswordChangeValidation? Validation = null,
    int? RetryAfterSeconds = null)
{
    public static PasswordChangeResult Ok() => new(PasswordChangeFailureKind.None);

    public static PasswordChangeResult ReauthRequired() => new(PasswordChangeFailureKind.ReauthRequired);

    public static PasswordChangeResult ValidationFailed(PasswordChangeValidation validation) =>
        new(PasswordChangeFailureKind.ValidationFailed, Validation: validation);

    public static PasswordChangeResult Unauthenticated() => new(PasswordChangeFailureKind.Unauthenticated);

    public static PasswordChangeResult Locked(int retryAfterSeconds) =>
        new(PasswordChangeFailureKind.Locked, RetryAfterSeconds: retryAfterSeconds);

    public static PasswordChangeResult CurrentPasswordIncorrect() => new(PasswordChangeFailureKind.CurrentPasswordIncorrect);

    public static PasswordChangeResult PasswordPwned() => new(PasswordChangeFailureKind.PasswordPwned);
}
