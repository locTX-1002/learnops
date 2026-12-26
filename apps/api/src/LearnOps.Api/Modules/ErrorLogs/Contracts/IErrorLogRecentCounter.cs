namespace LearnOps.Api.Modules.ErrorLogs.Contracts;

/// <summary>Đếm bản ghi lỗi chưa xóa của người dùng từ một mốc giờ UTC để module khác không đọc thẳng bảng error_logs.</summary>
public interface IErrorLogRecentCounter
{
    Task<int> CountSinceAsync(Guid userId, DateTimeOffset sinceUtc, CancellationToken cancellationToken = default);
}
