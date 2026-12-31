namespace LearnOps.Api.Modules.Review.Contracts;

/// <summary>Đọc mốc thời gian ôn thẻ trong khoảng [startUtc, endUtc) để dựng bản đồ hoạt động mà không lộ bảng Review (ADR-0001).</summary>
public interface IReviewActivityReader
{
    Task<IReadOnlyList<DateTimeOffset>> GetReviewedTimestampsAsync(
        Guid userId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        CancellationToken cancellationToken = default);
}
