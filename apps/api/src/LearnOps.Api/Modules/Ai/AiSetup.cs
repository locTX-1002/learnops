using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.Ai;

public static class AiSetup
{
    public static void AddAiModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(AiOptions.FromConfiguration(configuration));
        services.AddScoped<AiQuotaService>();
        services.AddScoped<AiQuizService>();
        services.AddScoped<IUserDataExportSource, AiQuestionDataExportSource>();
        services.AddScoped<IReviewCardSource, AiQuestionReviewSource>();
        services.AddHttpClient<IAiServiceClient, HttpAiServiceClient>(client =>
        {
            // Dịch vụ AI chờ nhà cung cấp tối đa 60 giây; BFF bỏ cuộc sau 90 giây.
            client.Timeout = TimeSpan.FromSeconds(80);
        });
    }
}
