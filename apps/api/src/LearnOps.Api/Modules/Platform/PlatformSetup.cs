using System.Globalization;
using System.Security.Cryptography;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Ops;
using LearnOps.Api.Modules.Platform.Passwords;
using LearnOps.Api.Modules.Platform.Trash;
using LearnOps.Api.Modules.Platform.Turnstile;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Platform;

public static class PlatformSetup
{
    public static void AddPlatformModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddEmailSending(configuration);
        services.AddSingleton<EmailSignal>();
        services.AddScoped<IEmailQuota, EmailQuota>();
        services.AddScoped<IEmailOutbox, EmailOutbox>();
        services.AddScoped<IActivityLog, ActivityLogWriter>();
        services.AddScoped<IStudyActivityReader, StudyActivityReader>();
        services.AddScoped<TrashService>();
        services.AddHostedService<EmailWorker>();
        services.AddOpsAlerts(configuration);
        services.AddOpsChecks();

        services.AddOptions<TurnstileOptions>()
            .Configure(options => options.SecretKey = configuration[TurnstileOptions.SecretKeyName])
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<TurnstileOptions>, TurnstileOptionsValidator>();
        services.AddHttpClient<ITurnstileVerifier, TurnstileVerifier>(client => client.Timeout = TurnstileOptions.Timeout);
        services.AddHttpClient<IPwnedPasswordChecker, HibpPasswordChecker>(client => client.Timeout = HibpPasswordChecker.RequestTimeout);
    }

    /// <summary>Phần gửi email mà API và job nền dùng chung (ADR-0006); mỗi bên tự đăng ký nơi dựng nội dung mình được gửi.</summary>
    public static void AddEmailSending(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<EmailOptions>().Configure(options =>
        {
            options.Provider = configuration["EMAIL_PROVIDER"] ?? "";
            options.From = configuration["EMAIL_FROM"] ?? "";
            options.ResendApiKey = configuration["RESEND_API_KEY"] ?? "";
            options.GmailClientId = configuration["GMAIL_CLIENT_ID"] ?? "";
            options.GmailClientSecret = configuration["GMAIL_CLIENT_SECRET"] ?? "";
            options.GmailRefreshToken = configuration["GMAIL_REFRESH_TOKEN"] ?? "";
            options.SmtpHost = configuration["SMTP_HOST"] ?? "";
            options.SmtpPort = int.TryParse(configuration["SMTP_PORT"], CultureInfo.InvariantCulture, out var port) ? port : 0;
            options.SmtpSecurity = configuration["SMTP_SECURITY"] ?? "";
            options.SmtpUsername = configuration["SMTP_USERNAME"] ?? "";
            options.SmtpPassword = configuration["SMTP_PASSWORD"] ?? "";
            options.ContentKey = configuration[EmailOptions.ContentKeyName] ?? "";
        }).ValidateOnStart();
        services.AddSingleton<IValidateOptions<EmailOptions>, EmailOptionsValidator>();

        services.AddSingleton<SmtpEmailSender>();
        services.TryAddSingleton<IEmailSender>(provider =>
        {
            var options = provider.GetRequiredService<IOptions<EmailOptions>>();
            return options.Value.Provider switch
            {
                EmailOptions.Resend => new ResendEmailSender(CreateClient(ResendEmailSender.BaseAddress), options),
                EmailOptions.Gmail => new GmailEmailSender(CreateClient(), options, provider.GetRequiredService<TimeProvider>()),
                _ => provider.GetRequiredService<SmtpEmailSender>(),
            };
        });

        services.AddSingleton(provider =>
        {
            var keyBytes = provider.GetRequiredService<IOptions<EmailOptions>>().Value.GetContentKeyBytes();
            try
            {
                return new EmailContentSealer(keyBytes);
            }
            finally
            {
                CryptographicOperations.ZeroMemory(keyBytes);
            }
        });
        services.AddSingleton<EmailDispatcher>();
    }

    // Client sống cùng tiến trình; đổi kết nối định kỳ để theo kịp khi nhà cung cấp đổi địa chỉ IP.
    private static HttpClient CreateClient(Uri? baseAddress = null) =>
        new(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }) { BaseAddress = baseAddress };

    private sealed class EmailOptionsValidator : IValidateOptions<EmailOptions>
    {
        public ValidateOptionsResult Validate(string? name, EmailOptions options) =>
            options.FindError() is { } error ? ValidateOptionsResult.Fail(error) : ValidateOptionsResult.Success;
    }

    private sealed class TurnstileOptionsValidator : IValidateOptions<TurnstileOptions>
    {
        public ValidateOptionsResult Validate(string? name, TurnstileOptions options) =>
            options.FindError() is { } error ? ValidateOptionsResult.Fail(error) : ValidateOptionsResult.Success;
    }
}
