namespace LearnOps.Api.Modules.Roadmaps;

public sealed record CreateRoadmapFromTemplateRequest(string? TemplateId);

public sealed record RoadmapTemplateListResponse(IReadOnlyList<RoadmapTemplateResponse> Items);

public sealed record RoadmapTemplateResponse(
    string Id,
    string Title,
    string Description,
    int WeekCount,
    int ItemCount,
    IReadOnlyList<RoadmapTemplateWeekResponse> Weeks);

public sealed record RoadmapTemplateWeekResponse(
    string Name,
    IReadOnlyList<RoadmapTemplateItemResponse> Items);

public sealed record RoadmapTemplateItemResponse(
    string Title,
    string? ResourceUrl);

internal sealed record RoadmapFromTemplateSnapshot(
    string Title,
    string TemplateId,
    int WeekCount,
    int ItemCount);
