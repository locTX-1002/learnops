namespace LearnOps.Api.Modules.Roadmaps;

public enum ItemStatus
{
    Todo,
    InProgress,
    Done,
}

public sealed class Item
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid WeekId { get; set; }

    public required Guid RoadmapId { get; init; }

    public required Guid UserId { get; init; }

    public required int Position { get; set; }

    public required string Title { get; set; }

    public string? DescriptionMd { get; set; }

    public string? ResourceUrl { get; set; }

    /// <summary>Mã màn chơi chép từ khóa mẫu; null là bài không có màn chơi (BR-60).</summary>
    public string? PlayKey { get; init; }

    public ItemStatus Status { get; set; }

    public DateTimeOffset? CompletedAt { get; set; }

    public int RowVersion { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBatchId { get; set; }

    /// <summary>Ba trường Moved/Prev chỉ có khi mục vừa bị chuyển do xóa tuần, để Hoàn tác (UC-04 A2).</summary>
    public Guid? MovedBatchId { get; set; }

    public Guid? PrevWeekId { get; set; }

    public int? PrevPosition { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
