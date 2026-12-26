using LearnOps.Api.Modules.Roadmaps.Contracts;

namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapsSetup
{
    public static void AddRoadmapsModule(this IServiceCollection services)
    {
        services.AddScoped<RoadmapService>();
        services.AddScoped<DashboardService>();
        services.AddScoped<IItemReferenceLookup, ItemReferenceLookup>();
        services.AddScoped<ItemDetailService>();
        services.AddScoped<WeekService>();
        services.AddScoped<ItemService>();
    }
}
