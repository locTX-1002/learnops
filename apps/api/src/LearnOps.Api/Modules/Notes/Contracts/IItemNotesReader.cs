namespace LearnOps.Api.Modules.Notes.Contracts;

public sealed record ItemNoteSummary(Guid Id, string DisplayTitle);

/// <summary>Đọc danh sách ghi chú gắn vào một mục học mà không để module khác chạm bảng notes (ADR-0001).</summary>
public interface IItemNotesReader
{
    /// <summary>Trang bài học chỉ cần các ghi chú sửa gần nhất; đủ số này thì web mở danh sách đã lọc theo bài.</summary>
    const int MaxItems = 20;

    Task<IReadOnlyList<ItemNoteSummary>> ListByItemAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default);
}
