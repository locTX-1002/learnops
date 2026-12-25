namespace LearnOps.Api.Modules.ErrorLogs.Contracts;

/// <summary>Đếm bản ghi lỗi chưa xóa gắn với danh sách mục học để module khác không đọc thẳng bảng error_logs.</summary>
public interface IErrorLogItemCounter
{
    Task<IReadOnlyDictionary<Guid, int>> CountByItemsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default);
}
