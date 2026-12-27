using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Cleanup;

public static class PlatformCleanupSetup
{
    /// <summary>Gọi trước module khác: xóa lỗi trong thùng rác xong thì tag của nó mới thành mồ côi.</summary>
    public static void AddPlatformCleanup(this IServiceCollection services)
    {
        services.AddSingleton<CleanupRunner>();
        services.AddScoped<IActivityLog, ActivityLogWriter>();
        services.AddScoped<ICleanupStep, ExpiredTrashCleanup>();
        services.AddScoped<ICleanupStep, FinishedEmailCleanup>();
        services.AddScoped<ICleanupStep, JobRunCleanup>();
    }
}
