namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>Hằng số nghiệp vụ của luồng đăng ký (FR-01, BR-01, BR-24, BR-37, BR-39, BR-45).</summary>
public static class SignupPolicy
{
    public const int DefaultMaxAccounts = 50;
    public const int MaxEmailsPerHourPerAddress = 3;
    public const int MaxEmailsPerHourPerIp = 10;

    public const int CodeLength = 6;
    public const short MaxCodeAttempts = 5;
    public const short MaxCodeFails24h = 10;

    public const int MinPasswordLength = 8;
    public const int MaxPasswordLength = 128;
    public const int MaxTokenInputLength = 200;

    public static readonly TimeSpan EmailWindow = TimeSpan.FromHours(1);
    public static readonly TimeSpan LinkLifetime = TimeSpan.FromHours(24);
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan CompletionTokenLifetime = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan ResendCooldown = TimeSpan.FromSeconds(60);
    public static readonly TimeSpan CodeLock15Minutes = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan CodeLock24Hours = TimeSpan.FromHours(24);
    public static readonly TimeSpan CodeFailWindow = TimeSpan.FromHours(24);

    public const string LinkTokenPrefix = "sg_";
    public const string CompletionTokenPrefix = "ct_";
    public const int RandomTokenBytes = 32;
    public const int MinHmacKeyBytes = 32;
    public const int CodeUpperBound = 1_000_000;
}
