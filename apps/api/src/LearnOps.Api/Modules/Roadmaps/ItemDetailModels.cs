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
    IReadOnlyList<ItemErrorLogResponse> ErrorLogs,
    LessonPlaceResponse? Place = null,
    string? PlayKey = null,
    PlayResponse? LastPlay = null);

public sealed record LessonPlaceResponse(
    int WeekPosition,
    int ItemIndex,
    int WeekItemCount,
    Guid? NextItemId,
    string? NextItemTitle,
    Guid? WeekHomeworkId);

public sealed record ItemNoteResponse(Guid Id, string DisplayTitle);

public sealed record ItemErrorLogResponse(Guid Id, string Symptom);
