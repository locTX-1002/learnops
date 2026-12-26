namespace LearnOps.Api.Modules.ErrorLogs;

public sealed record CreateErrorLogRequest(
    string? Symptom,
    string? RootCauseMd,
    string? FixMd,
    string?[]? Tags,
    Guid? ItemId);

public sealed record SaveErrorLogRequest(
    string? Symptom,
    string? RootCauseMd,
    string? FixMd,
    string?[]? Tags,
    Guid? ItemId,
    int? Version);

public sealed record ErrorLogListResponse(IReadOnlyList<ErrorLogListItemResponse> Items, string? NextCursor);

public sealed record ErrorLogListItemResponse(
    Guid Id,
    string Symptom,
    IReadOnlyList<string> Tags,
    string? ItemTitle,
    DateTimeOffset UpdatedAt);

public sealed record CreateErrorLogResponse(Guid Id, int Version, DateTimeOffset CreatedAt);

public sealed record ErrorLogDetailResponse(
    Guid Id,
    string Symptom,
    string? RootCauseMd,
    string? FixMd,
    IReadOnlyList<string> Tags,
    Guid? ItemId,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string? ItemTitle);

public sealed record SaveErrorLogResponse(
    Guid Id,
    Guid? ItemId,
    int Version,
    DateTimeOffset UpdatedAt);

public sealed record DeleteErrorLogResponse(Guid BatchId, DateTimeOffset UndoExpiresAt);

public sealed record TagSuggestionResponse(IReadOnlyList<TagSuggestionItemResponse> Items);

public sealed record TagSuggestionItemResponse(string Name, int UsageCount);

public abstract record CreateErrorLogResult
{
    public sealed record Created(CreateErrorLogResponse Response) : CreateErrorLogResult;

    public sealed record ItemNotFound : CreateErrorLogResult;
}

public abstract record SaveErrorLogResult
{
    public sealed record Saved(SaveErrorLogResponse Response) : SaveErrorLogResult;

    public sealed record NotFound : SaveErrorLogResult;

    public sealed record Conflict(int CurrentVersion) : SaveErrorLogResult;
}

internal sealed record ErrorLogDeleteSnapshot(Guid BatchId);
