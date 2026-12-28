namespace LearnOps.Api.Modules.Roadmaps;

public sealed class Roadmap
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required string Title { get; set; }

    /// <summary>Mã khóa mẫu đã dùng; null là lộ trình tự tạo (BR-55).</summary>
    public string? TemplateId { get; init; }

    /// <summary>Khác null là đang tạm dừng (BR-58). Không tính là sửa lộ trình nên không đổi UpdatedAt.</summary>
    public DateTimeOffset? PausedAt { get; set; }

    /// <summary>Tăng khi thêm, xóa, đổi thứ tự tuần (BR-23).</summary>
    public int StructureVersion { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    /// <summary>Gom các dòng bị xóa cùng một thao tác để khôi phục cùng nhau.</summary>
    public Guid? DeletedBatchId { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
