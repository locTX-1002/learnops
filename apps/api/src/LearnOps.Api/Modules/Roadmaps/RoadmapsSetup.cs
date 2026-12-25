namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapsSetup
{
    public static void AddRoadmapsModule(this IServiceCollection services)
    {
        services.AddScoped<RoadmapService>();
        services.AddScoped<WeekService>();
        services.AddScoped<ItemService>();
    }
}
