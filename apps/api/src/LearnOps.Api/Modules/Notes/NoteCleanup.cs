using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

/// <summary>Xóa trắng dấu vết gỡ liên kết khi hết hạn hoàn tác hoặc mục cũ đã bị xóa cứng (BR-36).</summary>
public sealed class NoteUnlinkTraceCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public string Name => "dấu vết gỡ liên kết ghi chú";

    // Không đổi updated_at, row_version để không lệch thứ tự danh sách và không gây 409 giả.
    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
        db.Database.ExecuteSqlAsync(
            $"""
            UPDATE notes
            SET unlinked_batch_id = NULL, prev_item_id = NULL, unlinked_at = NULL
            WHERE id IN (
                SELECT id
                FROM notes
                WHERE unlinked_batch_id IS NOT NULL
                  AND (unlinked_at < {time.UndoClosedBefore} OR prev_item_id IS NULL)
                FOR NO KEY UPDATE SKIP LOCKED)
            """,
            cancellationToken);
}

public static class NotesCleanupSetup
{
    public static void AddNotesCleanup(this IServiceCollection services)
    {
        services.AddScoped<INoteItemUnlinker, NoteItemUnlinker>();
        services.AddScoped<ITrashSource, NoteTrashSource>();
        services.AddScoped<ICleanupStep, NoteUnlinkTraceCleanup>();
    }
}
