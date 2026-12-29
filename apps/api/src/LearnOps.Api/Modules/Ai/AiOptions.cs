using System.Globalization;

namespace LearnOps.Api.Modules.Ai;

/// <summary>Cấu hình dịch vụ AI stateless, hạn mức token/ngày và thời gian tạm ngưng khi gặp 429 (FR-08, BR-11).</summary>
public sealed class AiOptions
{
    public const string ServiceUrlEnvName = "AI_SERVICE_URL";
    public const string InternalKeyEnvName = "INTERNAL_API_KEY";
    public const string DailyTokenLimitEnvName = "AI_DAILY_TOKEN_LIMIT";
    public const string MaxInputTokensEnvName = "AI_MAX_INPUT_TOKENS";
    public const string PauseMinutesEnvName = "AI_PAUSE_MINUTES";
    public const string ProviderEnvName = "AI_PROVIDER";
    public const string PromptVersionEnvName = "AI_PROMPT_VERSION";

    public string? ServiceUrl { get; set; }

    public string? InternalApiKey { get; set; }

    public int DailyTokenLimit { get; set; } = 20_000;

    public int MaxInputTokens { get; set; } = 6_000;

    public int PauseMinutes { get; set; } = 60;

    public string Provider { get; set; } = "gemini";

    public string PromptVersion { get; set; } = "v1";

    public bool IsConfigured => Uri.TryCreate(ServiceUrl, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
        && !string.IsNullOrWhiteSpace(InternalApiKey);

    public static AiOptions FromConfiguration(IConfiguration configuration)
    {
        var options = new AiOptions
        {
            ServiceUrl = configuration[ServiceUrlEnvName]?.Trim().TrimEnd('/'),
            InternalApiKey = configuration[InternalKeyEnvName]?.Trim(),
            Provider = string.IsNullOrWhiteSpace(configuration[ProviderEnvName]) ? "gemini" : configuration[ProviderEnvName]!.Trim(),
            PromptVersion = string.IsNullOrWhiteSpace(configuration[PromptVersionEnvName]) ? "v1" : configuration[PromptVersionEnvName]!.Trim(),
        };

        if (int.TryParse(configuration[DailyTokenLimitEnvName], NumberStyles.Integer, CultureInfo.InvariantCulture, out var daily) && daily > 0)
        {
            options.DailyTokenLimit = daily;
        }

        if (int.TryParse(configuration[MaxInputTokensEnvName], NumberStyles.Integer, CultureInfo.InvariantCulture, out var maxInput) && maxInput > 0)
        {
            options.MaxInputTokens = maxInput;
        }

        if (int.TryParse(configuration[PauseMinutesEnvName], NumberStyles.Integer, CultureInfo.InvariantCulture, out var pause) && pause > 0)
        {
            options.PauseMinutes = pause;
        }

        return options;
    }
}
