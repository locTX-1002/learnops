using LearnOps.Api.Common;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace LearnOps.Api.Data;

public static class DatabaseSetup
{
    public static void AddDatabase(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Api");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException("Thiếu ConnectionStrings__Api (xem .env.example).");
        }

        services.AddSingleton<EmailSignalInterceptor>();
        services.AddDbContext<LearnOpsDbContext>((provider, options) => options
            .UseLearnOpsPostgres(connectionString)
            .AddInterceptors(provider.GetRequiredService<EmailSignalInterceptor>()));
    }

    public static DbContextOptionsBuilder UseLearnOpsPostgres(this DbContextOptionsBuilder options, string? connectionString) =>
        options
            .UseNpgsql(connectionString, npgsql => npgsql
                .MapEnum<AccountStatus>()
                .MapEnum<UiLanguage>()
                .MapEnum<UiTheme>()
                .MapEnum<ItemStatus>()
                // Schema riêng để quyền của user runtime trên schema public không lan sang bảng này.
                .MigrationsHistoryTable("history", "migrations"))
            .UseSnakeCaseNamingConvention();
}

/// <summary>Chỉ dùng cho lệnh "dotnet ef". Migration chạy bằng user chủ DB, không bằng user runtime (ADR-0002).</summary>
public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<LearnOpsDbContext>
{
    public LearnOpsDbContext CreateDbContext(string[] args)
    {
        var configuration = new ConfigurationManager();
        configuration.AddEnvironmentVariables();
        configuration.AddEnvFile(Directory.GetCurrentDirectory());

        // Tạo migration không cần kết nối, nên thiếu chuỗi thì để lệnh cần DB tự báo lỗi.
        var options = new DbContextOptionsBuilder<LearnOpsDbContext>();
        options.UseLearnOpsPostgres(configuration.GetConnectionString("Owner"));
        return new LearnOpsDbContext(options.Options);
    }
}
