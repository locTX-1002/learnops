namespace LearnOps.Api.Modules.Platform.Contracts;

public enum ActivityEntityType
{
    Roadmap,
    Week,
    Item,
    Note,
    ErrorLog,
    Homework,
    ReviewCard,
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
    ReviewCompleted,
}

/// <param name="Before">Trạng thái trước khi đổi, lưu JSON; không chứa nội dung ghi chú.</param>
/// <param name="After">Trạng thái sau khi đổi, lưu JSON; không chứa nội dung ghi chú.</param>
public sealed record ActivityEntry(
    Guid UserId,
    ActivityEntityType EntityType,
    Guid EntityId,
    ActivityAction Action,
    Guid? RoadmapId = null,
    object? Before = null,
    object? After = null,
    DateTimeOffset? OccurredAt = null);

/// <summary>Ghi nhật ký hoạt động chung (FR-13, BR-27).</summary>
public interface IActivityLog
{
    /// <summary>Chỉ thêm dòng vào DbContext hiện tại; module gọi tự SaveChanges để cùng transaction.</summary>
    void Record(ActivityEntry entry);
}
