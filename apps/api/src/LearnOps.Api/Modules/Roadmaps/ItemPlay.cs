namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Một lượt chơi xong màn chơi của bài học (FR-19). Lượt mới nhất cho đường ray vẽ trên bản đồ.</summary>
public sealed class ItemPlay
{
    /// <summary>Mã do trình duyệt sinh, để gửi lại khi mất mạng không tạo thêm lượt.</summary>
    public required Guid Id { get; init; }

    public required Guid ItemId { get; init; }

    public required Guid UserId { get; init; }

    public required string PlayKey { get; init; }

    /// <summary>JSON mảng <see cref="PlayResult"/>.</summary>
    public required string Results { get; init; }

    /// <summary>Độ cao đường ray đã kẻ, từ trái sang phải, 0 đến 100; null khi màn không có nét kẻ.</summary>
    public short[]? Track { get; init; }

    public required DateTimeOffset FinishedAt { get; init; }
}
