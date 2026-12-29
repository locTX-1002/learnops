namespace LearnOps.Api.Modules.Notes.Contracts;

public sealed record NoteContentSnapshot(Guid Id, string? Title, string ContentMd, int RowVersion);

/// <summary>Đọc nội dung ghi chú đang hoạt động của đúng chủ sở hữu cho module khác (FR-08).</summary>
public interface INoteContentReader
{
    Task<NoteContentSnapshot?> GetActiveNoteAsync(Guid userId, Guid noteId, CancellationToken cancellationToken = default);

    /// <summary>Id mọi ghi chú ngoài thùng rác, để file xuất dữ liệu bỏ câu hỏi của ghi chú đã xóa (FR-15).</summary>
    Task<IReadOnlyList<Guid>> GetActiveNoteIdsAsync(Guid userId, CancellationToken cancellationToken = default);

    /// <summary>Tiêu đề hiển thị của mọi ghi chú ngoài thùng rác (lọc tùy chọn theo noteId) cho hàng đợi ôn thẻ (FR-20).</summary>
    Task<IReadOnlyDictionary<Guid, string>> GetActiveNoteTitlesAsync(
        Guid userId, Guid? noteId = null, CancellationToken cancellationToken = default);
}
