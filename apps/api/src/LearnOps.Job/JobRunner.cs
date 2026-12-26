using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.Extensions.Logging;

namespace LearnOps.Job;

/// <summary>Một lần chạy của job nền: xử lý email đến hạn, rồi dọn dữ liệu quá hạn (ADR-0006, BR-36).</summary>
public sealed class JobRunner(EmailDispatcher emails, CleanupRunner cleanup, TimeProvider time, ILogger<JobRunner> logger)
{
    /// <returns>false nếu có phần lỗi, để lần chạy báo đỏ.</returns>
    public async Task<bool> RunAsync(CancellationToken cancellationToken = default)
    {
        var emailsSucceeded = true;
        try
        {
            // Chạy trước phần dọn để email vừa đánh dấu hết hạn được xóa ngay nếu đã quá thời hạn giữ.
            // Chốt mốc lúc bắt đầu: nhà cung cấp treo lâu thì email lỗi vẫn chờ lần chạy sau, không đốt hết 3 lượt.
            await emails.DispatchDueAsync(cancellationToken, dueBefore: time.GetUtcNow(), onSetupError: reason =>
            {
                emailsSucceeded = false;
                logger.LogError("Gửi email bị từ chối ({Reason}), cần người sửa cấu hình", reason);
            });
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            emailsSucceeded = false;
            logger.LogError(ex, "Xử lý email đến hạn lỗi, chạy tiếp phần dọn dữ liệu");
        }

        return await cleanup.RunAsync(cancellationToken) && emailsSucceeded;
    }
}
