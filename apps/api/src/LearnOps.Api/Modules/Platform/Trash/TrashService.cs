using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Trash;

/// <summary>Hoàn tác, liệt kê, khôi phục và xóa vĩnh viễn (FR-13, UC-04 A2, UC-06). Mỗi module tự khóa bảng của mình.</summary>
public sealed class TrashService(
    LearnOpsDbContext db,
    IEnumerable<ITrashSource> sources,
    IActivityLog activityLog,
    TimeProvider time)
{
    public async Task<TrashListResponse> ListAsync(
        Guid userId, ActivityEntityType? type, int limit, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default)
    {
        var entries = new List<TrashEntry>();
        foreach (var source in sources.Where(s => type is null || s.Handles(type.Value)))
        {
            // Mỗi nguồn trả limit + 1 dòng đầu nên trộn lại vẫn đúng thứ tự chung.
            entries.AddRange(await source.ListAsync(userId, type, limit + 1, cursor, cancellationToken));
        }

        var page = entries.OrderByDescending(e => e.DeletedAt).ThenByDescending(e => e.Id).Take(limit).ToList();
        var nextCursor = entries.Count > limit ? UpdatedAtCursorCodec.Encode(page[^1].DeletedAt, page[^1].Id) : null;

        return new TrashListResponse(
            [.. page.Select(e => new TrashItemResponse(
                TrashPolicy.FormatType(e.Type),
                e.Id,
                e.Title,
                e.ChildCount,
                e.PurgeWeekCount,
                e.PurgeItemCount,
                e.DeletedAt,
                e.DeletedAt + TrashPolicy.Retention))],
            nextCursor);
    }

    public async Task<UndoOutcome> UndoAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default)
    {
        // Hạn tính theo lúc nhận request, không tính thời gian chờ khóa.
        var receivedAt = time.GetUtcNow();

        var (source, batch) = await FindBatchAsync(userId, batchId, cancellationToken);
        if (source is null || batch is null)
        {
            return await NotFoundUnlessUndoneAsync(userId, batchId, receivedAt, cancellationToken);
        }

        if (TrashPolicy.IsUndoExpired(batch.DeletedAt, receivedAt))
        {
            return UndoOutcome.Expired;
        }

        var structureVersion = batch.Type == ActivityEntityType.Week
            ? await GetDeletedStructureVersionAsync(userId, batch, cancellationToken)
            : null;

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var result = await source.UndoAsync(userId, batch, structureVersion, cancellationToken);
        if (result.Status != TrashStatus.Ok)
        {
            await tx.RollbackAsync(cancellationToken);

            // Bấm đúp: request kia vừa hoàn tác xong trong lúc request này chờ khóa thì vẫn là thành công.
            return result.Status == TrashStatus.Gone
                ? await NotFoundUnlessUndoneAsync(userId, batchId, receivedAt, cancellationToken)
                : UndoOutcome.Conflict;
        }

        RecordRestored(userId, batch.Type, batch.Id, result.RoadmapId, batchId, RestoredSnapshot.ViaUndo);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return UndoOutcome.Undone;
    }

    public async Task<TrashResult> RestoreAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var result = await SourceOf(type).RestoreAsync(userId, type, id, cancellationToken);
        if (result.Status != TrashStatus.Ok)
        {
            await tx.RollbackAsync(cancellationToken);
            return result;
        }

        RecordRestored(userId, type, id, result.RoadmapId, result.BatchId, RestoredSnapshot.ViaTrash);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return result;
    }

    public async Task<bool> PurgeAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        if (type == ActivityEntityType.Roadmap)
        {
            // Lịch sử đi theo lộ trình (BR-22). Gọi trước khi xóa vì hàm chỉ nhận lộ trình đang ở thùng rác;
            // API không có quyền xóa thẳng activity_logs. Dòng purged ghi sau, để trống roadmap_id nên còn lại.
            await db.Database
                .SqlQuery<int>($"SELECT public.purge_trashed_roadmap_history({userId}, {id}) AS \"Value\"")
                .SingleAsync(cancellationToken);
        }

        var result = await SourceOf(type).PurgeAsync(userId, type, id, cancellationToken: cancellationToken);
        if (result.Status != TrashStatus.Ok)
        {
            await tx.RollbackAsync(cancellationToken);
            return false;
        }

        activityLog.Record(new ActivityEntry(
            userId,
            type,
            id,
            ActivityAction.Purged,
            RoadmapId: type == ActivityEntityType.Roadmap ? null : result.RoadmapId));
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return true;
    }

    private ITrashSource SourceOf(ActivityEntityType type) => sources.Single(s => s.Handles(type));

    private void RecordRestored(
        Guid userId, ActivityEntityType type, Guid id, Guid? roadmapId, Guid? batchId, string via) =>
        activityLog.Record(new ActivityEntry(
            userId, type, id, ActivityAction.Restored, RoadmapId: roadmapId, After: new RestoredSnapshot(batchId, via)));

    private async Task<(ITrashSource? Source, TrashBatch? Batch)> FindBatchAsync(
        Guid userId, Guid batchId, CancellationToken cancellationToken)
    {
        foreach (var source in sources)
        {
            if (await source.FindBatchAsync(userId, batchId, cancellationToken) is { } batch)
            {
                return (source, batch);
            }
        }

        return (null, null);
    }

    private async Task<UndoOutcome> NotFoundUnlessUndoneAsync(
        Guid userId, Guid batchId, DateTimeOffset receivedAt, CancellationToken cancellationToken)
    {
        // Chỉ tìm trong 24 giờ để dùng index (user_id, occurred_at).
        var since = receivedAt - TrashPolicy.UndoneLookback;
        var batch = batchId.ToString("D");
        var undone = await db.Database
            .SqlQuery<bool>(
                $"""
                SELECT EXISTS (
                    SELECT 1
                    FROM activity_logs
                    WHERE user_id = {userId}
                      AND occurred_at >= {since}
                      AND action = 'restored'
                      AND after ->> 'batchId' = {batch}
                      AND after ->> 'via' = {RestoredSnapshot.ViaUndo}
                ) AS "Value"
                """)
            .SingleAsync(cancellationToken);

        return undone ? UndoOutcome.Undone : UndoOutcome.NotFound;
    }

    private async Task<int?> GetDeletedStructureVersionAsync(
        Guid userId, TrashBatch batch, CancellationToken cancellationToken)
    {
        var batchId = batch.BatchId.ToString("D");
        var versions = await db.Database
            .SqlQuery<int?>(
                $"""
                SELECT (after ->> 'structureVersion')::int AS "Value"
                FROM activity_logs
                WHERE user_id = {userId}
                  AND occurred_at >= {batch.DeletedAt}
                  AND entity_id = {batch.Id}
                  AND action = 'deleted'
                  AND after ->> 'batchId' = {batchId}
                """)
            .ToListAsync(cancellationToken);

        return versions.FirstOrDefault();
    }
}
