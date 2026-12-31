namespace LearnOps.Api.Modules.Review.Contracts;

/// <summary>Số thẻ đến hạn và lượt ôn trong ngày học (4h sáng theo giờ người học) cho thẻ Hôm nay.</summary>
public sealed record TodayReviewSnapshot(
    int DueCount,
    int ReviewedTodayCount,
    string? FirstDueTitle,
    IReadOnlySet<Guid> ReviewedErrorLogIdsToday);

/// <summary>Đọc tóm tắt ôn thẻ cho thẻ Hôm nay mà không lộ bảng Review sang module khác (ADR-0001).</summary>
public interface ITodayReviewReader
{
    Task<TodayReviewSnapshot> GetTodaySnapshotAsync(
        Guid userId,
        DateTimeOffset nowUtc,
        DateTimeOffset dayStartUtc,
        DateTimeOffset dayEndUtc,
        CancellationToken cancellationToken = default);
}
