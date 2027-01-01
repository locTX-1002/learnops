namespace LearnOps.Api.Modules.Review.Contracts;

/// <summary>
/// Một câu người học từng làm sai: chơi sai trong bài, hoặc chấm Quên khi ôn.
/// IsRemembered là đã nhớ lại được trong lần ôn gần nhất.
/// </summary>
public sealed record ReviewMistake(
    string SourceType,
    Guid? ItemId,
    string? ContextTitle,
    string Prompt,
    string Answer,
    bool IsRemembered,
    DateTimeOffset LastWrongAt);

/// <summary>Gom câu từng sai cho Nhật ký lỗi mà không lộ bảng Review sang module khác (ADR-0001).</summary>
public interface IReviewMistakeReader
{
    /// <summary>Câu chưa nhớ đứng trước, trong mỗi nhóm câu mới sai đứng trước. Không gồm lỗi người học tự ghi.</summary>
    Task<IReadOnlyList<ReviewMistake>> ListByRoadmapAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default);
}
