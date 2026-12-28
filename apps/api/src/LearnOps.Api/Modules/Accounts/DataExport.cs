namespace LearnOps.Api.Modules.Accounts;

/// <summary>Một lần yêu cầu xuất toàn bộ dữ liệu của người dùng trong ngày giờ Việt Nam (FR-15, BR-28).</summary>
public sealed class DataExport
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required DateOnly ExportDate { get; init; }

    public required string Status { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }
}
