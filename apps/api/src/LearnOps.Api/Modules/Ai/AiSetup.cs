using LearnOps.Api.Modules.Ai.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.Ai;

public static class AiSetup
{
    public static void AddAiModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(AiOptions.FromConfiguration(configuration));
        services.AddAiQuestionLookup();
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

    /// <summary>Job nền dọn ghi chú cần tra câu hỏi AI mà không cần phần còn lại của module.</summary>
    public static void AddAiQuestionLookup(this IServiceCollection services) =>
        services.AddScoped<IAiNoteQuestionReader, AiNoteQuestionReader>();
}
