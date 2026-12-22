using NpgsqlTypes;

namespace LearnOps.Api.Modules.Notes;

public sealed class Note
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public Guid? ItemId { get; set; }

    public string? Title { get; set; }

    /// <summary>Markdown gốc, lưu nguyên văn (TC-25).</summary>
    public string ContentMd { get; set; } = "";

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
