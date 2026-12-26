using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Xóa tag không còn bản ghi lỗi nào dùng, kể cả lỗi trong thùng rác (BR-20, BR-36, TC-65d).</summary>
public sealed class OrphanTagCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public string Name => "tag mồ côi";

    public async Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        // Hai câu, không gộp: câu thứ hai mới thấy liên kết mà request khác vừa commit trước khi mình khóa được tag.
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var candidates = await db.Database
            .SqlQuery<Guid>(
                $"""
                SELECT t.id AS "Value"
                FROM tags t
                WHERE NOT EXISTS (SELECT 1 FROM error_log_tags elt WHERE elt.tag_id = t.id)
                FOR UPDATE SKIP LOCKED
                """)
            .ToListAsync(cancellationToken);
        var deleted = await db.Tags
            .Where(t => candidates.Contains(t.Id) && !db.ErrorLogTags.Any(elt => elt.TagId == t.Id))
            .ExecuteDeleteAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return deleted;
    }
}

/// <summary>Xóa trắng dấu vết gỡ liên kết khi hết hạn hoàn tác hoặc mục cũ đã bị xóa cứng (BR-36).</summary>
public sealed class ErrorLogUnlinkTraceCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public string Name => "dấu vết gỡ liên kết lỗi";

    // Không đổi updated_at, row_version để không lệch thứ tự danh sách và không gây 409 giả.
    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
        db.Database.ExecuteSqlAsync(
            $"""
            UPDATE error_logs
            SET unlinked_batch_id = NULL, prev_item_id = NULL, unlinked_at = NULL
            WHERE id IN (
                SELECT id
                FROM error_logs
                WHERE unlinked_batch_id IS NOT NULL
                  AND (unlinked_at < {time.UndoClosedBefore} OR prev_item_id IS NULL)
                FOR NO KEY UPDATE SKIP LOCKED)
            """,
            cancellationToken);
}

public static class ErrorLogsCleanupSetup
{
    public static void AddErrorLogsCleanup(this IServiceCollection services)
    {
        services.AddScoped<IErrorLogItemUnlinker, ErrorLogItemUnlinker>();
        services.AddScoped<ITrashSource, ErrorLogTrashSource>();
        services.AddScoped<ICleanupStep, OrphanTagCleanup>();
        services.AddScoped<ICleanupStep, ErrorLogUnlinkTraceCleanup>();
    }
}
