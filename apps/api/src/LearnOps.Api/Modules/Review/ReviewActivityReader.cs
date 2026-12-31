using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Review;

/// <summary>Truy vấn chỉ mục (user_id, reviewed_at) lấy mốc thời gian các lượt ôn thẻ trong khung [startUtc, endUtc).</summary>
public sealed class ReviewActivityReader(LearnOpsDbContext db) : IReviewActivityReader
{
    public async Task<IReadOnlyList<DateTimeOffset>> GetReviewedTimestampsAsync(
        Guid userId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        CancellationToken cancellationToken = default)
    {
        var start = startUtc.ToUniversalTime();
        var end = endUtc.ToUniversalTime();

        return await db.ReviewLogs.AsNoTracking()
            .Where(l => l.UserId == userId && l.ReviewedAt >= start && l.ReviewedAt < end)
            .Select(l => l.ReviewedAt)
            .ToListAsync(cancellationToken);
    }
}
