namespace LearnOps.Api.Modules.Roadmaps;

public sealed record CreateRoadmapRequest(string? Title);

public sealed record RenameRoadmapRequest(string? Title);

public sealed record RoadmapListResponse(IReadOnlyList<RoadmapListItemResponse> Items);

public sealed record RoadmapListItemResponse(
    Guid Id,
    string Title,
    int? Percent,
    int DoneCount,
    int TotalCount,
    DateTimeOffset UpdatedAt,
    string? TemplateId,
    string Status,
    NextStepResponse? NextStep);

/// <summary>Bài nên học tiếp (BR-57). Title là tên mục học, null khi là bài tập của tuần.</summary>
public sealed record NextStepResponse(string Type, Guid Id, string? Title, int WeekPosition);

public sealed record PauseRoadmapResponse(Guid Id, DateTimeOffset? PausedAt);

public sealed record CreateRoadmapResponse(
    Guid Id,
    string Title,
    int StructureVersion,
    DateTimeOffset CreatedAt);

public sealed record RoadmapDetailResponse(
    Guid Id,
    string Title,
    int StructureVersion,
    int? Percent,
    int DoneCount,
    int TotalCount,
    string? TemplateId,
    string Status,
    IReadOnlyList<RoadmapWeekResponse> Weeks);

public sealed record RoadmapWeekResponse(
    Guid Id,
    int Position,
    string? Name,
    int Version,
    int? Percent,
    bool IsOpen,
    WeekHomeworkResponse? Homework,
    IReadOnlyList<RoadmapItemResponse> Items);

public sealed record RoadmapItemResponse(
    Guid Id,
    int Position,
    string Title,
    string Status,
    int Version,
    int NoteCount,
    int ErrorLogCount,
    string? PlayKey);

public sealed record RenameRoadmapResponse(
    Guid Id,
    string Title,
    DateTimeOffset UpdatedAt);

public sealed record DeleteRoadmapResponse(
    Guid BatchId,
    DateTimeOffset UndoExpiresAt,
    int UnlinkedNotes,
    int UnlinkedErrorLogs);

internal sealed record RoadmapTitleSnapshot(string Title);

internal sealed record RoadmapPauseSnapshot(DateTimeOffset? PausedAt);

internal sealed record DeleteBatchSnapshot(Guid BatchId);
