namespace LearnOps.Api.Modules.Notes.Contracts;

/// <summary>Gỡ liên kết ghi chú khỏi các mục học vừa bị xóa mềm, giữ dấu vết hoàn tác (FR-13, TC-163).</summary>
public interface INoteItemUnlinker
{
    /// <summary>Trả số ghi chú đang sống đã được gỡ liên kết; không đổi updated_at và row_version.</summary>
    Task<int> UnlinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        DateTimeOffset unlinkedAt,
        CancellationToken cancellationToken = default);

    /// <summary>Gắn lại ghi chú đã gỡ bởi đúng lô này về các mục vừa hoàn tác, trong transaction hiện tại (TC-163).</summary>
    Task<int> RelinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        CancellationToken cancellationToken = default);
}
