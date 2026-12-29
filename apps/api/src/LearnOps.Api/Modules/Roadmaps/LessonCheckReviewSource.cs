using LearnOps.Api.Modules.Review.Contracts;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Nguồn câu thử nhanh của khóa mẫu sau khi bài đạt status = done (FR-20, Vòng 35: không có CRUD câu tự tạo).
/// Hiện trả danh sách rỗng cho tới khi tệp khóa mẫu gắn bộ câu kiểm tra.
/// </summary>
public sealed class LessonCheckReviewSource : IReviewCardSource
{
    private static readonly ReviewSourceBatch Empty = new([]);

    public string SourceType => "lesson_check";

    public Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default) =>
        Task.FromResult(Empty);
}
