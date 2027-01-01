namespace LearnOps.Api.Modules.Ai.Contracts;

/// <summary>Id câu hỏi AI của một ghi chú, để module Ôn tập xóa thẻ mà không đọc bảng của module AI (ADR-0001).</summary>
public interface IAiNoteQuestionReader
{
    Task<IReadOnlyList<Guid>> GetQuestionIdsAsync(Guid userId, Guid noteId, CancellationToken cancellationToken = default);
}
