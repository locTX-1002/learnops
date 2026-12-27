using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Platform.Ops;

public static class OpsSetup
{
    /// <summary>Phần cảnh báo mà API và job dùng chung; gọi sau AddEmailSending.</summary>
    public static void AddOpsAlerts(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<OpsAlertOptions>().Configure(options => options.Read(configuration)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<OpsAlertOptions>, OpsAlertOptionsValidator>();
        services.TryAddScoped<IEmailOutbox, EmailOutbox>();
        services.AddScoped<IEmailComposer, OpsAlertEmail>();
        services.AddScoped<OpsAlertService>();
    }

    /// <summary>Phần chỉ API có: kiểm khi có request.</summary>
    public static void AddOpsChecks(this IServiceCollection services)
    {
        services.AddSingleton<OpsCheckTrigger>();
        services.AddHostedService<OpsCheckWorker>();
    }
}
