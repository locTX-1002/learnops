using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.Review;

public static class ReviewSetup
{
    public static void AddReviewModule(this IServiceCollection services)
    {
        services.AddScoped<ReviewService>();
        services.AddScoped<IReviewCardCleanup, ReviewCardCleanup>();
        services.AddScoped<IUserDataExportSource, ReviewDataExportSource>();
    }
}
