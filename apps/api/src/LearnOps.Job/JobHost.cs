using LearnOps.Api.Common;
using LearnOps.Api.Common.Logging;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace LearnOps.Job;

/// <summary>Lắp job nền từ phần dọn của từng module; không nạp phần web, email hay khóa ký của API (ADR-0006).</summary>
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
        builder.Services.AddPlatformCleanup();
        builder.Services.AddErrorLogsCleanup();
        builder.Services.AddNotesCleanup();
        builder.Services.AddRoadmapsCleanup();
        builder.Services.AddAccountsCleanup();
        builder.Services.AddScoped<ICleanupStep, BffSessionCleanup>();
        return builder.Build();
    }
}
