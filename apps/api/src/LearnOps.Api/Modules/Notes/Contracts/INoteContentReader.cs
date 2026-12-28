namespace LearnOps.Api.Modules.Notes.Contracts;

public sealed record NoteContentSnapshot(Guid Id, string? Title, string ContentMd, int RowVersion);

/// <summary>Đọc nội dung ghi chú đang hoạt động của đúng chủ sở hữu cho module khác (FR-08).</summary>
public interface INoteContentReader
{
    Task<NoteContentSnapshot?> GetActiveNoteAsync(Guid userId, Guid noteId, CancellationToken cancellationToken = default);
}
