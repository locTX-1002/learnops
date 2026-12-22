using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class ErrorLog
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public Guid? ItemId { get; set; }

    public required string Symptom { get; set; }

    public string? RootCauseMd { get; set; }

    public string? FixMd { get; set; }

    /// <summary>DB tự sinh để tìm không dấu (BR-25).</summary>
    public NpgsqlTsVector SearchVector { get; private set; } = null!;

    public int RowVersion { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBatchId { get; set; }

    /// <summary>Giữ dấu vết khi xóa mục/lộ trình gỡ liên kết, để Hoàn tác gắn lại (UC-06).</summary>
    public Guid? UnlinkedBatchId { get; set; }

    public Guid? PrevItemId { get; set; }

    public DateTimeOffset? UnlinkedAt { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
