using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class OldErrorLogReader(LearnOpsDbContext db) : IOldErrorLogReader
{
    private const int MaxSymptomLength = 120;

    public async Task<OldErrorLogItem?> FindOldestToRevisitAsync(
        Guid userId,
        DateTimeOffset createdBeforeUtc,
        CancellationToken cancellationToken = default)
    {
        var cutoffUtc = createdBeforeUtc.ToUniversalTime();
        var row = await db.ErrorLogs.AsNoTracking()
            .Where(e => e.UserId == userId && e.CreatedAt < cutoffUtc)
            .OrderBy(e => e.UpdatedAt)
            .ThenBy(e => e.Id)
            .Select(e => new { e.Id, e.Symptom, e.CreatedAt, e.UpdatedAt })
            .FirstOrDefaultAsync(cancellationToken);

        return row is null
            ? null
            : new OldErrorLogItem(
                row.Id,
                SafeText.TruncateSafe(row.Symptom.Trim(), MaxSymptomLength),
                row.CreatedAt,
                row.UpdatedAt);
    }
}
