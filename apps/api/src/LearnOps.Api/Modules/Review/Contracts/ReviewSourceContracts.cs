namespace LearnOps.Api.Modules.Review.Contracts;

/// <summary>
/// Một thẻ hợp lệ đọc từ module nguồn còn sống của đúng người dùng (FR-20).
/// RoadmapId là khóa chứa thẻ; null khi bản ghi nguồn không gắn với bài nào.
/// </summary>
public sealed record ReviewSourceCandidate(
    string SourceType,
    Guid SourceId,
    string SourceKey,
    string Title,
    string Prompt,
    string Answer,
    string? ContextTitle,
    DateTimeOffset CreatedAt,
    Guid? RoadmapId = null);

/// <summary>Tập thẻ từ một nguồn kèm số lỗi thiếu mặt sau (chỉ nguồn error_log trả giá trị > 0).</summary>
public sealed record ReviewSourceBatch(
    IReadOnlyList<ReviewSourceCandidate> Candidates,
    int IncompleteErrorLogCount = 0);

/// <summary>Cung cấp thẻ ôn từ từng module nguồn theo ADR-0001 để Review không đọc thẳng bảng module khác.</summary>
public interface IReviewCardSource
{
    string SourceType { get; }

    Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default);
}

/// <summary>Xóa cứng lịch ôn khi bản ghi nguồn bị xóa vĩnh viễn khỏi Thùng rác hoặc job 30 ngày (BR-67).</summary>
public interface IReviewCardCleanup
{
    Task DeleteForSourcesAsync(
        Guid userId,
        string sourceType,
        IReadOnlyCollection<Guid> sourceIds,
        CancellationToken cancellationToken = default);

    Task DeleteForNoteQuestionsAsync(
        Guid userId,
        Guid noteId,
        CancellationToken cancellationToken = default);
}
