using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Cleanup;

/// <summary>Xóa email đã xong sau 32 ngày kể từ lúc tạo, kể cả gửi lỗi (BR-36, TC-144).</summary>
public sealed class FinishedEmailCleanup(LearnOpsDbContext db) : ICleanupStep
{
    // Dài hơn một tháng vì hạn mức email tháng đếm từ chính bảng này (BR-29).
    public static readonly TimeSpan Retention = TimeSpan.FromDays(32);

    public string Name => "email đã xong";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.EmailOutbox
            .Where(x => x.CreatedAt < before
                && (x.Status == EmailStatus.Sent || x.Status == EmailStatus.Failed || x.Status == EmailStatus.Expired))
            .ExecuteDeleteAsync(cancellationToken);
    }
}
