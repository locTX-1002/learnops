namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class Tag
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    /// <summary>Chữ thường, không trùng trong phạm vi một người (BR-20, BR-31).</summary>
    public required string Name { get; init; }

    public required DateTimeOffset CreatedAt { get; init; }
}

public sealed class ErrorLogTag
{
    public required Guid ErrorLogId { get; init; }

    public required Guid TagId { get; init; }
}
