namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Bài tập về nhà của một tuần (FR-17). Xóa tuần thì bài tập đi theo tuần, nên DeletedAt chỉ dùng khi xóa riêng bài tập.</summary>
public sealed class Homework
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid WeekId { get; init; }

    public required Guid RoadmapId { get; init; }

    public required Guid UserId { get; init; }

    public required string BriefMd { get; set; }

    public string? HintStartMd { get; set; }

    public string? HintPitfallMd { get; set; }

    public string? SampleMd { get; set; }

    public string? SubmissionUrl { get; set; }

    /// <summary>Lần nộp đầu tiên; đổi link sau đó không đổi giờ này.</summary>
    public DateTimeOffset? SubmittedAt { get; set; }

    public int RowVersion { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBatchId { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>Một tiêu chí đạt của bài tập, người học tự tích.</summary>
public sealed class HomeworkCriterion
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid HomeworkId { get; init; }

    public required Guid UserId { get; init; }

    public required int Position { get; set; }

    public required string Title { get; set; }

    public bool IsMet { get; set; }

    /// <summary>Bài nên học lại khi chưa đạt; xóa hẳn bài học thì thành null.</summary>
    public Guid? ItemId { get; set; }
}
