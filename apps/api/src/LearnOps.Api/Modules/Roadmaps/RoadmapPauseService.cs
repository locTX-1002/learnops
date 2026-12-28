using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Tạm dừng và học tiếp một khóa (BR-58). Không đổi tiến độ và không đổi updated_at nên thứ tự danh sách giữ nguyên.</summary>
public sealed class RoadmapPauseService(LearnOpsDbContext db, IActivityLog activityLog, TimeProvider time)
{
    public Task<PauseRoadmapResponse?> PauseAsync(Guid userId, Guid roadmapId, CancellationToken cancellationToken = default) =>
        SetPausedAsync(userId, roadmapId, paused: true, cancellationToken);

    public Task<PauseRoadmapResponse?> ResumeAsync(Guid userId, Guid roadmapId, CancellationToken cancellationToken = default) =>
        SetPausedAsync(userId, roadmapId, paused: false, cancellationToken);

    private async Task<PauseRoadmapResponse?> SetPausedAsync(
        Guid userId, Guid roadmapId, bool paused, CancellationToken cancellationToken)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var current = await db.LockRoadmapAsync(userId, roadmapId, cancellationToken);
        if (current is null)
        {
            return null;
        }

        // Gửi lại lần hai giữ nguyên thời điểm tạm dừng cũ và không ghi thêm nhật ký.
        if (current.PausedAt is not null == paused)
        {
            return new PauseRoadmapResponse(roadmapId, current.PausedAt);
        }

        var now = time.GetUtcNow();
        DateTimeOffset? pausedAt = paused ? now : null;
        await db.SetRoadmapPausedAtAsync(userId, roadmapId, pausedAt, cancellationToken);
        activityLog.RecordPause(userId, roadmapId, current.PausedAt, pausedAt, now);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new PauseRoadmapResponse(roadmapId, pausedAt);
    }
}

internal static class RoadmapPauseWrites
{
    /// <summary>Gọi khi đang giữ khóa dòng lộ trình.</summary>
    public static Task<int> SetRoadmapPausedAtAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, DateTimeOffset? pausedAt, CancellationToken cancellationToken) =>
        db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.PausedAt, pausedAt), cancellationToken);

    public static void RecordPause(
        this IActivityLog activityLog, Guid userId, Guid roadmapId, DateTimeOffset? before, DateTimeOffset? after, DateTimeOffset now) =>
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Roadmap,
            roadmapId,
            ActivityAction.Updated,
            RoadmapId: roadmapId,
            Before: new RoadmapPauseSnapshot(before),
            After: new RoadmapPauseSnapshot(after),
            OccurredAt: now));
}
