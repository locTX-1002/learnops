namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapsSetup
{
    public static void AddRoadmapsModule(this IServiceCollection services) =>
        services.AddScoped<RoadmapService>();
}
