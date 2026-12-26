using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Job;

/// <summary>Xóa dòng token của BFF sót lại quá 30 ngày (BR-36). Đặt ở job vì API không được chạm schema bff (ADR-0002).</summary>
public sealed class BffSessionCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(30);

    public string Name => "phiên BFF sót";

    // Job chỉ có SELECT, DELETE ở schema bff nên không dùng được FOR UPDATE; DELETE một câu là đủ.
    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.Database.ExecuteSqlAsync(
            $"DELETE FROM bff.sessions WHERE last_seen_at < {before}", cancellationToken);
    }
}
