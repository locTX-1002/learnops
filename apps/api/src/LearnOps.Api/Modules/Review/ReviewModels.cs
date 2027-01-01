namespace LearnOps.Api.Modules.Review;

public sealed record ReviewIntervalDto(int Value, string Unit);

public sealed record ReviewPreviewIntervalsDto(
    ReviewIntervalDto Again,
    ReviewIntervalDto Hard,
    ReviewIntervalDto Good,
    ReviewIntervalDto Easy);

public sealed record ReviewCardDto(
    string SourceType,
    Guid SourceId,
    string SourceKey,
    int? Version,
    string State,
    string Title,
    string Prompt,
    string Answer,
    string? ContextTitle,
    DateTimeOffset? NextReviewAt,
    ReviewPreviewIntervalsDto PreviewIntervals);

/// <summary>Số thẻ của một khóa, để mỗi khóa là một bộ ôn riêng (FR-20).</summary>
public sealed record ReviewDeckDto(Guid RoadmapId, int DueCount, int NewCount);

public sealed record ReviewDueResponse(
    int DueCount,
    int NewCount,
    int NewRemainingToday,
    int IncompleteErrorLogCount,
    int ReviewedTodayCount,
    IReadOnlyList<ReviewDeckDto> Decks,
    IReadOnlyList<ReviewCardDto> Cards);

public sealed record GradeReviewRequest(
    string? SourceType,
    Guid? SourceId,
    string? SourceKey,
    int? Rating,
    int? Version);

public sealed record GradedReviewCardDto(
    string SourceType,
    Guid SourceId,
    string SourceKey,
    int Version,
    string State,
    DateTimeOffset NextReviewAt,
    ReviewIntervalDto Interval);

public sealed record GradeReviewResponse(
    GradedReviewCardDto Card,
    int DueCount,
    int NewCount,
    int NewRemainingToday,
    int IncompleteErrorLogCount,
    int ReviewedTodayCount);

public sealed record GradeReviewCommand(
    ReviewSourceType SourceType,
    Guid SourceId,
    string SourceKey,
    int Rating,
    int? Version);
