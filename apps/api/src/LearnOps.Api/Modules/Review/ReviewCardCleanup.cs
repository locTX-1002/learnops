using LearnOps.Api.Data;
using LearnOps.Api.Modules.Ai.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Review;

/// <summary>Xóa cứng review_cards (và review_logs theo FK cascade) khi bản ghi nguồn bị xóa vĩnh viễn (BR-67).</summary>
public sealed class ReviewCardCleanup(LearnOpsDbContext db, IAiNoteQuestionReader aiQuestions) : IReviewCardCleanup
{
    public async Task DeleteForSourcesAsync(
        Guid userId,
        string sourceType,
        IReadOnlyCollection<Guid> sourceIds,
        CancellationToken cancellationToken = default)
    {
        if (sourceIds.Count == 0)
        {
            return;
        }

        var parsed = ReviewPolicy.ParseSourceType(sourceType);
        if (parsed is null)
        {
            return;
        }

        var ids = sourceIds.ToArray();
        await db.ReviewCards
            .Where(c => c.UserId == userId && c.SourceType == parsed.Value && ids.Contains(c.SourceId))
            .ExecuteDeleteAsync(cancellationToken);
    }

    public async Task DeleteForNoteQuestionsAsync(
        Guid userId,
        Guid noteId,
        CancellationToken cancellationToken = default)
    {
        var questionIds = await aiQuestions.GetQuestionIdsAsync(userId, noteId, cancellationToken);
        await DeleteForSourcesAsync(userId, ReviewPolicy.AiQuestionSource, questionIds, cancellationToken);
    }
}
