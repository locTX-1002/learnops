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
    DateTimeOffset UpdatedAt);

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
    int ErrorLogCount);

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

internal sealed record DeleteBatchSnapshot(Guid BatchId);
