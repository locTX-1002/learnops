using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Platform.Contracts;

/// <summary>Một dòng gốc của lô xóa đang hiện trong Thùng rác.</summary>
public sealed record TrashEntry(
    ActivityEntityType Type,
    Guid Id,
    string? Title,
    int? ChildCount,
    int? PurgeWeekCount,
    int? PurgeItemCount,
    DateTimeOffset DeletedAt);

/// <summary>Dòng gốc của một lô xóa, đọc khi chưa khóa.</summary>
public sealed record TrashBatch(Guid BatchId, ActivityEntityType Type, Guid Id, Guid? RoadmapId, DateTimeOffset DeletedAt);

/// <summary>Dòng gốc của một lô đã quá hạn giữ, của bất kỳ người dùng nào.</summary>
public sealed record ExpiredTrash(Guid UserId, ActivityEntityType Type, Guid Id);

public enum TrashStatus
{
    Ok,
    Gone,
    UndoConflict,
    ParentInTrash,
    WeekRequired,
    HomeworkExists,
}

/// <param name="RoadmapId">Lộ trình chứa dòng này; với ParentInTrash là lộ trình phải khôi phục trước.</param>
public sealed record TrashResult(
    TrashStatus Status,
    Guid? RoadmapId = null,
    Guid? BatchId = null,
    Guid? WeekId = null,
    int? Position = null)
{
    public static readonly TrashResult Gone = new(TrashStatus.Gone);
    public static readonly TrashResult UndoConflict = new(TrashStatus.UndoConflict);
}

/// <summary>
/// Module sở hữu dữ liệu tự khóa và ghi bảng của mình (ADR-0001). Undo, Restore, Purge phải chạy trong transaction
/// của nơi gọi và kiểm lại dòng gốc sau khi khóa.
/// </summary>
public interface ITrashSource
{
    bool Handles(ActivityEntityType type);

    /// <summary>Lấy tối đa <paramref name="take"/> dòng gốc, sắp theo (deleted_at, id) giảm dần.</summary>
    Task<IReadOnlyList<TrashEntry>> ListAsync(
        Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default);

    Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default);

    /// <param name="deletedStructureVersion">Phiên bản cấu trúc ghi trong nhật ký lúc xóa tuần; loại khác bỏ qua.</param>
    Task<TrashResult> UndoAsync(
        Guid userId, TrashBatch batch, int? deletedStructureVersion, CancellationToken cancellationToken = default);

    Task<TrashResult> RestoreAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default);

    /// <param name="deletedBefore">Chỉ xóa nếu dòng vào thùng rác trước mốc này; null là xóa theo yêu cầu người dùng.</param>
    Task<TrashResult> PurgeAsync(
        Guid userId, ActivityEntityType type, Guid id, DateTimeOffset? deletedBefore = null, CancellationToken cancellationToken = default);

    /// <summary>Chỉ cho job nền: liệt kê dòng gốc quá hạn của mọi người dùng, cũ nhất trước.</summary>
    Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(DateTimeOffset deletedBefore, CancellationToken cancellationToken = default);
}
