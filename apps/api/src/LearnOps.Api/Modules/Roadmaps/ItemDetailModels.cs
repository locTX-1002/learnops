namespace LearnOps.Api.Modules.Roadmaps;

public sealed record ItemDetailResponse(
    Guid Id,
    Guid WeekId,
    Guid RoadmapId,
    string Title,
    string? DescriptionMd,
    string? ResourceUrl,
    string Status,
    int Version,
    Guid? BlockingHomeworkId,
    IReadOnlyList<ItemNoteResponse> Notes,
    IReadOnlyList<ItemErrorLogResponse> ErrorLogs);

public sealed record ItemNoteResponse(Guid Id, string DisplayTitle);

public sealed record ItemErrorLogResponse(Guid Id, string Symptom);
