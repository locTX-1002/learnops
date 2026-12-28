namespace LearnOps.Api.Modules.Ai;

public static class AiSetup
{
    public static void AddAiModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(AiOptions.FromConfiguration(configuration));
        services.AddScoped<AiQuotaService>();
        services.AddScoped<AiQuizService>();
        services.AddHttpClient<IAiServiceClient, HttpAiServiceClient>(client =>
        {
            client.Timeout = TimeSpan.FromSeconds(30);
        });
    }
}
