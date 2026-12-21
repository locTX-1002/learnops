namespace LearnOps.Api.Modules.Roadmaps;

public sealed class Week
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid RoadmapId { get; init; }

    public required Guid UserId { get; init; }

    public required int Position { get; set; }

    public string? Name { get; set; }

    public int RowVersion { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBatchId { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
