namespace LearnOps.Api.Modules.Notes.Contracts;

/// <summary>Đếm ghi chú chưa xóa gắn với danh sách mục học để module khác không đọc thẳng bảng notes.</summary>
public interface INoteItemCounter
{
    Task<IReadOnlyDictionary<Guid, int>> CountByItemsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default);
}
