using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Xóa trắng dấu vết của mục đã chuyển do xóa tuần khi hết hạn hoàn tác hoặc tuần cũ đã bị xóa cứng (UC-04 A2, BR-36).</summary>
public sealed class MovedItemTraceCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public string Name => "dấu vết mục đã chuyển";

    // Lúc chuyển có đặt updated_at, nên updated_at quá hạn thì lần xóa tuần chắc chắn quá hạn. Không dò deleted_at của tuần:
    // sau khi chờ khóa, câu này vẫn đọc bảng tuần bằng ảnh chụp cũ và có thể xóa nhầm dấu vết vừa ghi.
    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
        db.Database.ExecuteSqlAsync(
            $"""
            UPDATE items
            SET moved_batch_id = NULL, prev_week_id = NULL, prev_position = NULL
            WHERE id IN (
                SELECT id
                FROM items
                WHERE moved_batch_id IS NOT NULL
                  AND (updated_at < {time.UndoClosedBefore} OR prev_week_id IS NULL)
                FOR NO KEY UPDATE SKIP LOCKED)
            """,
            cancellationToken);
}

public static class RoadmapsCleanupSetup
{
    public static void AddRoadmapsCleanup(this IServiceCollection services)
    {
        services.AddScoped<IItemReferenceLookup, ItemReferenceLookup>();
        services.AddScoped<ITrashSource, RoadmapTrashSource>();
        services.AddScoped<ITrashSource, HomeworkTrashSource>();
        services.AddScoped<ICleanupStep, MovedItemTraceCleanup>();
    }
}
