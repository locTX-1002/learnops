using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Ops;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LearnOps.Job;

/// <summary>
/// Một lần chạy của job nền: xử lý email đến hạn, dọn dữ liệu quá hạn, ghi kết quả, rồi kiểm tra vận hành
/// (ADR-0006, BR-36, NFR-10).
/// </summary>
public sealed class JobRunner(
    EmailDispatcher emails, CleanupRunner cleanup, IServiceScopeFactory scopes, TimeProvider time, ILogger<JobRunner> logger)
{
    public const string EmailStep = "gửi email";

    /// <returns>false nếu có phần lỗi, để lần chạy báo đỏ.</returns>
    public async Task<bool> RunAsync(CancellationToken cancellationToken = default)
    {
        var startedAt = time.GetUtcNow();

        // Chạy trước phần dọn để email vừa đánh dấu hết hạn được xóa ngay nếu đã quá thời hạn giữ.
        // Chốt mốc lúc bắt đầu: nhà cung cấp treo lâu thì email lỗi vẫn chờ lần chạy sau, không đốt hết 3 lượt.
        var emailsSucceeded = await DispatchAsync(dueBefore: startedAt, only: null, cancellationToken);
        var failedCleanups = await cleanup.RunAsync(cancellationToken);
        IReadOnlyCollection<string> failedSteps = emailsSucceeded ? failedCleanups : [EmailStep, .. failedCleanups];

        // Ghi trước khi kiểm, để lần lỗi thứ hai được cảnh báo ngay trong chính lần chạy đó.
        var recorded = await RecordAsync(startedAt, failedSteps, cancellationToken);
        var checkedOps = await CheckOpsAsync(cancellationToken);
        return failedSteps.Count == 0 && recorded && checkedOps;
    }

    private async Task<bool> DispatchAsync(DateTimeOffset dueBefore, EmailKind? only, CancellationToken cancellationToken)
    {
        var succeeded = true;
        try
        {
            await emails.DispatchDueAsync(cancellationToken, dueBefore, only: only, onSetupError: reason =>
            {
                succeeded = false;
                logger.LogError("Gửi email bị từ chối ({Reason}), cần người sửa cấu hình", reason);
            });
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            succeeded = false;
            logger.LogError(ex, "Xử lý email đến hạn lỗi, chạy tiếp phần còn lại");
        }

        return succeeded;
    }

    private async Task<bool> RecordAsync(
        DateTimeOffset startedAt, IReadOnlyCollection<string> failedSteps, CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
            db.JobRuns.Add(JobRun.Finish(JobKind.Cleanup, startedAt, time.GetUtcNow(), failedSteps));
            await db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogError(ex, "Không ghi được kết quả lần chạy");
            return false;
        }
    }

    private async Task<bool> CheckOpsAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            if (!await scope.ServiceProvider.GetRequiredService<OpsAlertService>().CheckFromJobAsync(cancellationToken))
            {
                return true;
            }
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogError(ex, "Kiểm tra vận hành lỗi");
            return false;
        }

        // Gửi ngay trong lần chạy này; chỉ gửi loại cảnh báo để không thử lại sớm email vừa lỗi.
        return await DispatchAsync(time.GetUtcNow(), EmailKind.OpsAlert, cancellationToken);
    }
}
