namespace LearnOps.Api.Modules.Notes.Contracts;

public sealed record ItemNoteSummary(Guid Id, string DisplayTitle);

/// <summary>Đọc danh sách ghi chú gắn vào một mục học mà không để module khác chạm bảng notes (ADR-0001).</summary>
public interface IItemNotesReader
{
    Task<IReadOnlyList<ItemNoteSummary>> ListByItemAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default);
}
