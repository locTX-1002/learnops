namespace LearnOps.Api.Modules.Platform;

public enum ActivityEntityType
{
    Roadmap,
    Week,
    Item,
    Note,
    ErrorLog,
}

public enum ActivityAction
{
    Created,
    Updated,
    Moved,
    StatusChanged,
    Deleted,
    Restored,
    Purged,
    Overwritten,
}

/// <summary>Nhật ký hoạt động (FR-13). Before/After là JSON, không chứa nội dung ghi chú.</summary>
public sealed class ActivityLog
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    /// <summary>Không có khóa ngoại: lịch sử lộ trình lọc theo cột này (BR-27).</summary>
    public Guid? RoadmapId { get; init; }

    public required ActivityEntityType EntityType { get; init; }

    public required Guid EntityId { get; init; }

    public required ActivityAction Action { get; init; }

    public string? Before { get; init; }

    public string? After { get; init; }

    public required DateTimeOffset OccurredAt { get; init; }
}
