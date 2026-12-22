namespace LearnOps.Api.Modules.Accounts.PasswordReset;

/// <summary>Hằng số nghiệp vụ của luồng quên và đặt lại mật khẩu (FR-10, BR-01, BR-29, BR-40).</summary>
public static class PasswordResetPolicy
{
    public const string TokenPrefix = "pr_";
    public const int RandomTokenBytes = 32;
    public const int MaxTokenInputLength = 200;
    public const string TokenLockScope = "password-reset-token";

    public static readonly TimeSpan LinkLifetime = TimeSpan.FromMinutes(30);
}
