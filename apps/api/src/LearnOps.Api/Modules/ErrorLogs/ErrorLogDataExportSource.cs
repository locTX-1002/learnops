using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Xuất nhật ký lỗi và tag đang hoạt động của đúng chủ sở hữu (FR-15).</summary>
public sealed class ErrorLogDataExportSource(LearnOpsDbContext db) : IUserDataExportSource
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var logs = await db.ErrorLogs.AsNoTracking()
            .Where(e => e.UserId == userId)
            .OrderByDescending(e => e.UpdatedAt)
            .ThenByDescending(e => e.Id)
            .Select(e => new
            {
                e.Id,
                e.ItemId,
                e.Symptom,
                e.RootCauseMd,
                e.FixMd,
                Version = e.RowVersion,
                e.CreatedAt,
                e.UpdatedAt,
            })
            .ToListAsync(cancellationToken);

        var logIds = logs.Select(l => l.Id).ToArray();
        var tagRows = logIds.Length == 0
            ? []
            : await (
                from link in db.ErrorLogTags.AsNoTracking()
                join tag in db.Tags.AsNoTracking() on link.TagId equals tag.Id
                where tag.UserId == userId && logIds.Contains(link.ErrorLogId)
                orderby tag.Name
                select new { link.ErrorLogId, tag.Name })
                .ToListAsync(cancellationToken);

        var tagsByLog = tagRows.ToLookup(t => t.ErrorLogId, t => t.Name);
        var payload = logs.Select(l => new
        {
            l.Id,
            l.ItemId,
            l.Symptom,
            l.RootCauseMd,
            l.FixMd,
            Tags = tagsByLog[l.Id].ToArray(),
            l.Version,
            l.CreatedAt,
            l.UpdatedAt,
        });

        return [new ExportArchiveEntry("error-logs.json", JsonSerializer.Serialize(payload, JsonOptions))];
    }
}
