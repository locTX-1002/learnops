namespace LearnOps.Api.Modules.Notes;

public sealed record CreateNoteRequest(string? Title, string? ContentMd, Guid? ItemId);

public sealed record SaveNoteRequest(string? Title, string? ContentMd, Guid? ItemId, int? Version, bool Overwrite = false);

public sealed record NoteListResponse(IReadOnlyList<NoteListItemResponse> Items, string? NextCursor);

public sealed record NoteListItemResponse(
    Guid Id,
    string DisplayTitle,
    bool HasTitle,
    string Excerpt,
    string? ItemTitle,
    DateTimeOffset UpdatedAt);

public sealed record CreateNoteResponse(Guid Id, int Version, DateTimeOffset CreatedAt);

public sealed record NoteDetailResponse(
    Guid Id,
    string? Title,
    string ContentMd,
    Guid? ItemId,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string? ItemTitle);

public sealed record SaveNoteResponse(
    Guid Id,
    string? Title,
    Guid? ItemId,
    int Version,
    DateTimeOffset UpdatedAt);

public sealed record NoteServerSnapshot(
    string? Title,
    string ContentMd,
    Guid? ItemId,
    string? ItemTitle,
    int Version,
    DateTimeOffset UpdatedAt);

public sealed record DeleteNoteResponse(Guid BatchId, DateTimeOffset UndoExpiresAt);

public abstract record CreateNoteResult
{
    public sealed record Created(CreateNoteResponse Response) : CreateNoteResult;

    public sealed record ItemNotFound : CreateNoteResult;
}

public abstract record SaveNoteResult
{
    public sealed record Saved(SaveNoteResponse Response) : SaveNoteResult;

    public sealed record NotFound : SaveNoteResult;

    public sealed record Conflict(int CurrentVersion, NoteServerSnapshot Server) : SaveNoteResult;
}

internal sealed record NoteOverwriteSnapshot(int Version, Guid? ItemId);

internal sealed record NoteDeleteSnapshot(Guid BatchId);
