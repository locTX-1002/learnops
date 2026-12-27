using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Cleanup;

/// <summary>Xóa kết quả chạy job sau 32 ngày kể từ lúc chạy xong (BR-36).</summary>
public sealed class JobRunCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(32);

    public string Name => "kết quả chạy job";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.JobRuns.Where(x => x.FinishedAt < before).ExecuteDeleteAsync(cancellationToken);
    }
}
