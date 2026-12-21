namespace LearnOps.Api.Modules.Platform.Turnstile;

/// <summary>Cấu hình Cloudflare Turnstile siteverify (BR-46). Thiếu khóa bí mật thì API không khởi động.</summary>
public sealed class TurnstileOptions
{
    public const string SecretKeyName = "Turnstile:SecretKey";
    public const string SecretKeyEnvName = "Turnstile__SecretKey";
    public static readonly Uri VerifyUri = new("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(3);
    public const int MaxTokenLength = 2048;

    public string? SecretKey { get; set; }

    public string? FindError() =>
        string.IsNullOrWhiteSpace(SecretKey)
            ? $"Thiếu biến môi trường {SecretKeyEnvName} (khóa bí mật Cloudflare Turnstile; xem .env.example)."
            : null;
}
