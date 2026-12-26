using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class ErrorLogRecentCounter(LearnOpsDbContext db) : IErrorLogRecentCounter
{
    public Task<int> CountSinceAsync(
        Guid userId, DateTimeOffset sinceUtc, CancellationToken cancellationToken = default)
    {
        // Npgsql yêu cầu tham số timestamptz mang offset 0; HasQueryFilter của ErrorLog tự loại bản ghi trong thùng rác (BR-19).
        var cutoffUtc = sinceUtc.ToUniversalTime();
        return db.ErrorLogs.AsNoTracking()
            .CountAsync(e => e.UserId == userId && e.CreatedAt >= cutoffUtc, cancellationToken);
    }
}
