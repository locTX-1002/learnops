using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Review;

/// <summary>Xuất toàn bộ lịch ôn và nhật ký ôn thẻ FSRS-5 của đúng chủ sở hữu (FR-15, BR-67).</summary>
public sealed class ReviewDataExportSource(LearnOpsDbContext db) : IUserDataExportSource
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var cardRows = await db.ReviewCards.AsNoTracking()
            .Where(c => c.UserId == userId)
            .OrderBy(c => c.CreatedAt)
            .ThenBy(c => c.Id)
            .ToListAsync(cancellationToken);

        var logRows = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.UserId == userId)
            .OrderBy(l => l.ReviewedAt)
            .ThenBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var cards = cardRows.Select(c => new
        {
            c.Id,
            SourceType = ReviewPolicy.FormatSourceType(c.SourceType),
            c.SourceId,
            c.SourceKey,
            State = ReviewPolicy.FormatState(c.State),
            c.Stability,
            c.Difficulty,
            c.Reps,
            c.Lapses,
            c.LastReviewAt,
            c.NextReviewAt,
            c.Version,
            c.CreatedAt,
            c.UpdatedAt,
        });

        var logs = logRows.Select(l => new
        {
            l.Id,
            l.ReviewCardId,
            l.Rating,
            StateBefore = ReviewPolicy.FormatState(l.StateBefore),
            StateAfter = ReviewPolicy.FormatState(l.StateAfter),
            l.IntervalMinutes,
            l.ReviewedAt,
        });

        var payload = new { cards, logs };
        return [new ExportArchiveEntry("review-cards.json", JsonSerializer.Serialize(payload, JsonOptions))];
    }
}
