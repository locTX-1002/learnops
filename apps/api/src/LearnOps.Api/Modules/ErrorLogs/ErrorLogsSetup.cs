using LearnOps.Api.Modules.ErrorLogs.Contracts;

namespace LearnOps.Api.Modules.ErrorLogs;

public static class ErrorLogsSetup
{
    public static void AddErrorLogsModule(this IServiceCollection services)
    {
        services.AddScoped<IErrorLogItemCounter, ErrorLogItemCounter>();
        services.AddScoped<IErrorLogItemUnlinker, ErrorLogItemUnlinker>();
        services.AddScoped<IItemErrorLogsReader, ItemErrorLogsReader>();
    }
}
