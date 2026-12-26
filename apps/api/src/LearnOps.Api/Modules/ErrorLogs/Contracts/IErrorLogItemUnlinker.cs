namespace LearnOps.Api.Modules.ErrorLogs.Contracts;

/// <summary>Gỡ liên kết bản ghi lỗi khỏi các mục học vừa bị xóa mềm, giữ dấu vết hoàn tác (FR-13, TC-163).</summary>
public interface IErrorLogItemUnlinker
{
    /// <summary>Trả số bản ghi lỗi đang sống đã được gỡ liên kết; không đổi updated_at và row_version.</summary>
    Task<int> UnlinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        DateTimeOffset unlinkedAt,
        CancellationToken cancellationToken = default);

    /// <summary>Gắn lại bản ghi lỗi đã gỡ bởi đúng lô này về các mục vừa hoàn tác, trong transaction hiện tại (TC-163).</summary>
    Task<int> RelinkItemsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> itemIds,
        Guid batchId,
        CancellationToken cancellationToken = default);
}
