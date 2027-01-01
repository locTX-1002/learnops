using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.Review;

public static class ReviewSetup
{
    public static void AddReviewModule(this IServiceCollection services)
    {
        services.AddScoped<ReviewService>();
        services.AddScoped<ITodayReviewReader, TodayReviewReader>();
        services.AddScoped<IReviewActivityReader, ReviewActivityReader>();
        services.AddScoped<IReviewMistakeReader, ReviewMistakeReader>();
        services.AddReviewCleanup();
        services.AddScoped<IUserDataExportSource, ReviewDataExportSource>();
    }

    public static void AddReviewCleanup(this IServiceCollection services) =>
        services.AddScoped<IReviewCardCleanup, ReviewCardCleanup>();
}
