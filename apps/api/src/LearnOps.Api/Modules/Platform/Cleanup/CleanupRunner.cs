using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Trash;

namespace LearnOps.Api.Modules.Platform.Cleanup;

/// <summary>Chạy lần lượt mọi bước dọn theo thứ tự đăng ký; một bước lỗi không chặn các bước sau.</summary>
public sealed class CleanupRunner(IServiceScopeFactory scopes, TimeProvider time, ILogger<CleanupRunner> logger)
{
    // Hoàn tác tính hạn lúc nhận request rồi mới chờ khóa, nên chừa thêm thời gian cho request đang chờ.
    public static readonly TimeSpan UndoGrace = TimeSpan.FromMinutes(1);

    /// <returns>Tên các bước lỗi; rỗng nếu mọi bước đều xong.</returns>
    public async Task<IReadOnlyList<string>> RunAsync(CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var cleanupTime = new CleanupTime(now, now - TrashPolicy.UndoWindow - UndoGrace);
        var failedSteps = new List<string>();

        for (var index = 0; ; index++)
        {
            // Mỗi bước một scope: DbContext hỏng ở bước trước không ảnh hưởng bước sau.
            await using var scope = scopes.CreateAsyncScope();
            var step = scope.ServiceProvider.GetServices<ICleanupStep>().ElementAtOrDefault(index);
            if (step is null)
            {
                return failedSteps;
            }

            try
            {
                var affected = await step.RunAsync(cleanupTime, cancellationToken);
                logger.LogInformation("Dọn {Step}: {Affected} dòng", step.Name, affected);
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                failedSteps.Add(step.Name);
                logger.LogError(ex, "Dọn {Step} lỗi, chạy tiếp bước sau", step.Name);
            }
        }
    }
}
