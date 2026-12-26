using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Trash;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Cleanup;

/// <summary>Xóa cứng dữ liệu ở thùng rác quá 30 ngày (UC-06 A3, TC-64). Mỗi dòng gốc một transaction ngắn.</summary>
public sealed class ExpiredTrashCleanup(
    LearnOpsDbContext db,
    IEnumerable<ITrashSource> sources,
    IActivityLog activityLog,
    ILogger<ExpiredTrashCleanup> logger) : ICleanupStep
{
    public string Name => "thùng rác quá hạn";

    public async Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - TrashPolicy.Retention;
        var purged = 0;
        var failed = 0;
        foreach (var source in sources)
        {
            foreach (var entry in await source.ListExpiredAsync(before, cancellationToken))
            {
                try
                {
                    purged += await PurgeAsync(source, entry, before, cancellationToken) ? 1 : 0;
                }
                catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
                {
                    // Một dòng hỏng không được chặn các dòng quá hạn còn lại ở mọi lần chạy sau.
                    failed++;
                    logger.LogError(ex, "Không xóa được một dòng {EntityType} quá hạn", entry.Type);
                }
                finally
                {
                    db.ChangeTracker.Clear();
                }
            }
        }

        return failed == 0
            ? purged
            : throw new InvalidOperationException($"Đã xóa {purged} dòng, còn {failed} dòng lỗi.");
    }

    private async Task<bool> PurgeAsync(
        ITrashSource source, ExpiredTrash entry, DateTimeOffset before, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Kiểm lại hạn trong câu xóa: dòng có thể vừa được khôi phục, hoặc khôi phục rồi xóa lại sau khi liệt kê.
        var result = await source.PurgeAsync(entry.UserId, entry.Type, entry.Id, before, cancellationToken);
        if (result.Status != TrashStatus.Ok)
        {
            return false;
        }

        var isRoadmap = entry.Type == ActivityEntityType.Roadmap;
        if (isRoadmap)
        {
            // Lịch sử đi theo lộ trình (BR-22). Job có quyền xóa thẳng, không dùng hàm hẹp dành cho API.
            await db.ActivityLogs
                .Where(a => a.RoadmapId == entry.Id && a.UserId == entry.UserId)
                .ExecuteDeleteAsync(cancellationToken);
        }

        activityLog.Record(new ActivityEntry(
            entry.UserId,
            entry.Type,
            entry.Id,
            ActivityAction.Purged,
            RoadmapId: isRoadmap ? null : result.RoadmapId,
            After: new PurgedSnapshot(PurgedSnapshot.ViaJob)));
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return true;
    }
}
