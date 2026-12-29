using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.ErrorLogs;

public static class ErrorLogsSetup
{
    public static void AddErrorLogsModule(this IServiceCollection services)
    {
        services.AddScoped<IErrorLogRecentCounter, ErrorLogRecentCounter>();
        services.AddScoped<IOldErrorLogReader, OldErrorLogReader>();
        services.AddScoped<IErrorLogItemCounter, ErrorLogItemCounter>();
        services.AddScoped<IErrorLogItemUnlinker, ErrorLogItemUnlinker>();
        services.AddScoped<ITrashSource, ErrorLogTrashSource>();
        services.AddScoped<IUserDataExportSource, ErrorLogDataExportSource>();
        services.AddScoped<IReviewCardSource, ErrorLogReviewSource>();
        services.AddScoped<IItemErrorLogsReader, ItemErrorLogsReader>();
        services.AddScoped<ErrorLogService>();
        services.AddScoped<ErrorLogReader>();
    }
}
