using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Review;

/// <summary>Gom số thẻ đến hạn và số lượt ôn trong khung [dayStartUtc, dayEndUtc) của người học (không đổi quy tắc 0:00 UTC+7 của trang Ôn tập).</summary>
public sealed class TodayReviewReader(
    LearnOpsDbContext db,
    IEnumerable<IReviewCardSource> sources) : ITodayReviewReader
{
    public async Task<TodayReviewSnapshot> GetTodaySnapshotAsync(
        Guid userId,
        DateTimeOffset nowUtc,
        DateTimeOffset dayStartUtc,
        DateTimeOffset dayEndUtc,
        CancellationToken cancellationToken = default)
    {
        var cutoffNow = nowUtc.ToUniversalTime();
        var startUtc = dayStartUtc.ToUniversalTime();
        var endUtc = dayEndUtc.ToUniversalTime();

        var candidates = new List<ReviewSourceCandidate>();
        foreach (var source in sources)
        {
            var batch = await source.LoadCandidatesAsync(userId, noteId: null, cancellationToken);
            candidates.AddRange(batch.Candidates);
        }

        var candidateTitles = candidates.ToDictionary(
            c => (c.SourceType, c.SourceId, c.SourceKey),
            c => c.Title);

        var dueCards = await db.ReviewCards.AsNoTracking()
            .Where(c => c.UserId == userId && c.NextReviewAt <= cutoffNow)
            .OrderBy(c => c.NextReviewAt)
            .ThenBy(c => c.Id)
            .Select(c => new { c.SourceType, c.SourceId, c.SourceKey })
            .ToListAsync(cancellationToken);

        var dueCount = 0;
        string? firstDueTitle = null;
        foreach (var card in dueCards)
        {
            var key = (ReviewPolicy.FormatSourceType(card.SourceType), card.SourceId, card.SourceKey);
            if (!candidateTitles.TryGetValue(key, out var title))
            {
                continue;
            }

            dueCount++;
            firstDueTitle ??= title;
        }

        var logsToday = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.UserId == userId && l.ReviewedAt >= startUtc && l.ReviewedAt < endUtc)
            .Join(
                db.ReviewCards.AsNoTracking().Where(c => c.UserId == userId),
                log => log.ReviewCardId,
                card => card.Id,
                (_, card) => new { card.SourceType, card.SourceId })
            .ToListAsync(cancellationToken);

        var reviewedErrorLogIds = new HashSet<Guid>();
        foreach (var entry in logsToday)
        {
            if (entry.SourceType == ReviewSourceType.ErrorLog)
            {
                reviewedErrorLogIds.Add(entry.SourceId);
            }
        }

        return new TodayReviewSnapshot(dueCount, logsToday.Count, firstDueTitle, reviewedErrorLogIds);
    }
}
