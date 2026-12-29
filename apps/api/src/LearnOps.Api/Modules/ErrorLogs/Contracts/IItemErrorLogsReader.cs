namespace LearnOps.Api.Modules.ErrorLogs.Contracts;

public sealed record ItemErrorLogSummary(Guid Id, string Symptom);

/// <summary>Đọc danh sách bản ghi lỗi gắn vào một mục học mà không để module khác chạm bảng error_logs (ADR-0001).</summary>
public interface IItemErrorLogsReader
{
    /// <summary>Trang bài học chỉ cần các lỗi mới nhất; đủ số này thì web mở nhật ký đã lọc theo bài.</summary>
    const int MaxItems = 20;

    Task<IReadOnlyList<ItemErrorLogSummary>> ListByItemAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default);
}
