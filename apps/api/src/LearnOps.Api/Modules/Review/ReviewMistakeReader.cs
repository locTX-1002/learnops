using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Review;

public sealed class ReviewMistakeReader(
    LearnOpsDbContext db,
    IEnumerable<IReviewCardSource> sources) : IReviewMistakeReader
{
    private const short Forgot = 1;

    public async Task<IReadOnlyList<ReviewMistake>> ListByRoadmapAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        var candidates = new List<ReviewSourceCandidate>();
        foreach (var source in sources.Where(s => s.SourceType != ReviewPolicy.ErrorLogSource))
        {
            var batch = await source.LoadCandidatesAsync(userId, noteId: null, cancellationToken);
            candidates.AddRange(batch.Candidates.Where(c => c.RoadmapId == roadmapId));
        }

        if (candidates.Count == 0)
        {
            return [];
        }

        var sourceIds = candidates.Select(c => c.SourceId).Distinct().ToArray();
        var cards = await db.ReviewCards.AsNoTracking()
            .Where(c => c.UserId == userId && sourceIds.Contains(c.SourceId))
            .Select(c => new
            {
                c.SourceType,
                c.SourceId,
                c.SourceKey,
                c.State,
                LastForgotAt = db.ReviewLogs
                    .Where(l => l.ReviewCardId == c.Id && l.UserId == userId && l.Rating == Forgot)
                    .Max(l => (DateTimeOffset?)l.ReviewedAt),
            })
            .ToListAsync(cancellationToken);
        var cardBySource = cards.ToDictionary(c => (ReviewPolicy.FormatSourceType(c.SourceType), c.SourceId, c.SourceKey));

        var mistakes = new List<ReviewMistake>();
        foreach (var candidate in candidates)
        {
            var card = cardBySource.GetValueOrDefault((candidate.SourceType, candidate.SourceId, candidate.SourceKey));
            var isPlay = candidate.SourceType == ReviewPolicy.PlayMistakeSource;
            // Câu thử nhanh của bài đã xong chỉ là lỗi khi người học từng chấm Quên.
            var lastWrongAt = card?.LastForgotAt ?? (isPlay ? candidate.CreatedAt : null);
            if (lastWrongAt is null)
            {
                continue;
            }

            mistakes.Add(new ReviewMistake(
                candidate.SourceType,
                candidate.SourceType == ReviewPolicy.AiQuestionSource ? null : candidate.SourceId,
                candidate.ContextTitle,
                candidate.Prompt,
                candidate.Answer,
                card?.State == ReviewCardState.Review,
                lastWrongAt.Value));
        }

        return mistakes
            .OrderBy(m => m.IsRemembered)
            .ThenByDescending(m => m.LastWrongAt)
            .ThenBy(m => m.Prompt, StringComparer.Ordinal)
            .ToList();
    }
}
