using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapsSetup
{
    public static void AddRoadmapsModule(this IServiceCollection services)
    {
        services.AddOptions<RoadmapTemplateOptions>().ValidateOnStart();
        services.AddSingleton<RoadmapTemplateStore>();
        services.AddSingleton<IValidateOptions<RoadmapTemplateOptions>, RoadmapTemplateOptionsValidator>();
        services.AddSingleton(sp =>
        {
            var options = sp.GetRequiredService<IOptions<RoadmapTemplateOptions>>().Value;
            var (catalog, errors) = sp.GetRequiredService<RoadmapTemplateStore>().LoadOnce(options);
            return catalog ?? throw new OptionsValidationException(nameof(RoadmapTemplateOptions), typeof(RoadmapTemplateOptions), errors);
        });

        services.AddOptions<PlayReviewCardOptions>().ValidateOnStart();
        services.AddSingleton<IValidateOptions<PlayReviewCardOptions>, PlayReviewCardOptionsValidator>();
        services.AddSingleton(sp => PlayReviewCardCatalog.Create(sp.GetRequiredService<IOptions<PlayReviewCardOptions>>().Value));

        services.AddScoped<RoadmapService>();
        services.AddScoped<RoadmapPauseService>();
        services.AddScoped<RoadmapNotebookService>();
        services.AddScoped<DashboardService>();
        services.AddScoped<DashboardActivityService>();
        services.AddScoped<TodayService>();
        services.AddScoped<RoadmapTemplateService>();
        services.AddScoped<ITrashSource, RoadmapTrashSource>();
        services.AddScoped<ITrashSource, HomeworkTrashSource>();
        services.AddScoped<IUserDataExportSource, RoadmapDataExportSource>();
        services.AddScoped<IReviewCardSource, PlayMistakeReviewSource>();
        services.AddScoped<IReviewCardSource, LessonCheckReviewSource>();
        services.AddScoped<HomeworkService>();
        services.AddScoped<IItemReferenceLookup, ItemReferenceLookup>();
        services.AddScoped<ItemDetailService>();
        services.AddScoped<PlayService>();
        services.AddScoped<WeekService>();
        services.AddScoped<WeekDeleteService>();
        services.AddScoped<ItemService>();
        services.AddScoped<ItemMoveService>();
        services.AddScoped<ItemDeleteService>();
    }
}
