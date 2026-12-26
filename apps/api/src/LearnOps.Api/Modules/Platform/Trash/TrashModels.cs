using System.Text.Json.Serialization;

namespace LearnOps.Api.Modules.Platform.Trash;

public sealed record TrashListResponse(IReadOnlyList<TrashItemResponse> Items, string? NextCursor);

public sealed record TrashItemResponse(
    string Type,
    Guid Id,
    string? Title,
    int? ChildCount,
    int? PurgeWeekCount,
    int? PurgeItemCount,
    DateTimeOffset DeletedAt,
    DateTimeOffset PurgeAt);

public sealed record RestoreResponse(
    string Type,
    Guid Id,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid? WeekId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Position);

public sealed record TrashParentResponse(string Type, Guid Id);

/// <summary>Mẫu nhật ký chung của hoàn tác và khôi phục (docs/api/README.md).</summary>
public sealed record RestoredSnapshot(Guid? BatchId, string Via)
{
    public const string ViaUndo = "undo";
    public const string ViaTrash = "trash";
}

/// <summary>Phân biệt job tự xóa khi quá hạn với người dùng bấm xóa vĩnh viễn (không có after).</summary>
public sealed record PurgedSnapshot(string Via)
{
    public const string ViaJob = "job";
}

public enum UndoOutcome
{
    Undone,
    NotFound,
    Expired,
    Conflict,
}
