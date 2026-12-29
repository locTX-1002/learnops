namespace LearnOps.Api.Modules.Review;

public enum ReviewSourceType
{
    ErrorLog,
    AiQuestion,
    PlayMistake,
    LessonCheck,
}

public enum ReviewCardState
{
    New,
    Learning,
    Review,
    Relearning,
}

/// <summary>Trạng thái lịch ôn FSRS-5 của một thẻ học (FR-20, ERD 0.20).</summary>
public sealed class ReviewCard
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required ReviewSourceType SourceType { get; init; }

    public required Guid SourceId { get; init; }

    public string SourceKey { get; init; } = "";

    public ReviewCardState State { get; set; } = ReviewCardState.Learning;

    public double Stability { get; set; }

    public double Difficulty { get; set; }

    public int Reps { get; set; }

    public int Lapses { get; set; }

    public DateTimeOffset? LastReviewAt { get; set; }

    public required DateTimeOffset NextReviewAt { get; set; }

    public int Version { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>Nhật ký chỉ thêm cho mỗi lượt chấm thẻ (FR-20, ERD 0.20).</summary>
public sealed class ReviewLog
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required Guid ReviewCardId { get; init; }

    public required short Rating { get; init; }

    public required ReviewCardState StateBefore { get; init; }

    public required ReviewCardState StateAfter { get; init; }

    public required int IntervalMinutes { get; init; }

    public required DateTimeOffset ReviewedAt { get; init; }
}
