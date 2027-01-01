using LearnOps.Api.Common;
using LearnOps.Api.Common.Logging;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Ops;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LearnOps.Job;

/// <summary>Lắp job nền từ phần gửi email chung và phần dọn của từng module; không nạp phần web hay khóa ký của API (ADR-0006).</summary>
public static class JobHost
{
    public static IHost Build(string[] args, Action<HostApplicationBuilder>? configure = null)
    {
        var builder = Host.CreateApplicationBuilder(args);
        if (builder.Environment.IsDevelopment())
        {
            builder.Configuration.AddEnvFile(Directory.GetCurrentDirectory());
        }

        builder.Logging.ClearProviders();
        builder.Logging.AddConsole(options => options.FormatterName = SafeJsonFormatter.FormatterName);
        builder.Logging.AddSafeJsonConsole();
        builder.Logging.AddFilter("Microsoft", LogLevel.Warning);

        builder.Services.AddSingleton(TimeProvider.System);
        configure?.Invoke(builder);

        var connectionString = builder.Configuration.GetConnectionString("Job");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException("Thiếu ConnectionStrings__Job (xem .env.example).");
        }

        builder.Services.AddDbContext<LearnOpsDbContext>(options => options.UseLearnOpsPostgres(connectionString));
        builder.Services.AddLocalization();
        builder.Services.AddEmailSending(builder.Configuration);
        builder.Services.AddAccountsNoticeEmails();
        builder.Services.AddOpsAlerts(builder.Configuration);
        builder.Services.AddSingleton<JobRunner>();
        builder.Services.AddPlatformCleanup();
        builder.Services.AddErrorLogsCleanup();
        builder.Services.AddNotesCleanup();
        builder.Services.AddRoadmapsCleanup();
        builder.Services.AddReviewCleanup();
        builder.Services.AddAiQuestionLookup();
        builder.Services.AddAccountsCleanup();
        builder.Services.AddScoped<ICleanupStep, BffSessionCleanup>();

        var host = builder.Build();
        try
        {
            // Job không gọi StartAsync nên ValidateOnStart không tự chạy.
            host.Services.GetRequiredService<IStartupValidator>().Validate();
            EnsureNoticeEmailsOnly(host.Services);
            return host;
        }
        catch
        {
            host.Dispose();
            throw;
        }
    }

    /// <summary>Email có link hay mã chỉ API được gửi: job gửi trễ tới 1 giờ thì link đã hết hạn (ADR-0006).</summary>
    private static void EnsureNoticeEmailsOnly(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var forbidden = scope.ServiceProvider.GetServices<IEmailComposer>()
            .Select(composer => composer.Kind)
            .Except(EmailPolicy.DeferrableKinds)
            .ToArray();
        if (forbidden.Length > 0)
        {
            throw new InvalidOperationException($"Job không được gửi email có link hay mã: {string.Join(", ", forbidden)}.");
        }
    }
}
