using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Phần nhật ký lỗi của Thùng rác (FR-13). Mọi câu bỏ query filter đều phải tự lọc user_id.</summary>
public sealed class ErrorLogTrashSource(
    LearnOpsDbContext db,
    IItemReferenceLookup itemLookup,
    IReviewCardCleanup reviewCleanup) : ITrashSource
{
    public bool Handles(ActivityEntityType type) => type == ActivityEntityType.ErrorLog;

    public async Task<IReadOnlyList<TrashEntry>> ListAsync(
        Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default)
    {
        var before = cursor?.UpdatedAt;
        var beforeId = cursor?.Id;
        var rows = await db.Database
            .SqlQuery<TrashedErrorLogRow>(
                $"""
                SELECT id,
                       left(symptom, {ErrorLogPolicy.MaxSymptomPreviewLength + 1}) AS symptom_preview,
                       deleted_at
                FROM error_logs
                WHERE user_id = {userId}
                  AND deleted_at IS NOT NULL
                  AND ({before}::timestamptz IS NULL OR (deleted_at, id) < ({before}::timestamptz, {beforeId}::uuid))
                ORDER BY deleted_at DESC, id DESC
                LIMIT {take}
                """)
            .ToListAsync(cancellationToken);

        return [.. rows.Select(r => new TrashEntry(
            ActivityEntityType.ErrorLog,
            r.Id,
            SafeText.TruncateSafe(r.SymptomPreview, ErrorLogPolicy.MaxSymptomPreviewLength),
            null,
            null,
            null,
            r.DeletedAt))];
    }

    public async Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default) =>
        await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking()
            .Where(e => e.UserId == userId && e.DeletedBatchId == batchId && e.DeletedAt != null)
            .Select(e => new TrashBatch(batchId, ActivityEntityType.ErrorLog, e.Id, null, e.DeletedAt!.Value))
            .FirstOrDefaultAsync(cancellationToken);

    public Task<TrashResult> UndoAsync(
        Guid userId, TrashBatch batch, int? deletedStructureVersion, CancellationToken cancellationToken = default) =>
        BringBackAsync(userId, batch.Id, batch.BatchId, cancellationToken);

    public Task<TrashResult> RestoreAsync(
        Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default) =>
        BringBackAsync(userId, id, expectedBatchId: null, cancellationToken);

    public async Task<TrashResult> PurgeAsync(
        Guid userId, ActivityEntityType type, Guid id, DateTimeOffset? deletedBefore = null, CancellationToken cancellationToken = default)
    {
        var deleted = await db.ErrorLogs.IgnoreQueryFilters()
            .Where(e => e.Id == id && e.UserId == userId && e.DeletedAt != null
                && (deletedBefore == null || e.DeletedAt < deletedBefore))
            .ExecuteDeleteAsync(cancellationToken);
        if (deleted == 0)
        {
            return TrashResult.Gone;
        }

        await reviewCleanup.DeleteForSourcesAsync(userId, "error_log", [id], cancellationToken);
        return new TrashResult(TrashStatus.Ok);
    }

    public async Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(
        DateTimeOffset deletedBefore, CancellationToken cancellationToken = default) =>
        await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking()
            .Where(e => e.DeletedAt < deletedBefore)
            .OrderBy(e => e.DeletedAt)
            .Select(e => new ExpiredTrash(e.UserId, ActivityEntityType.ErrorLog, e.Id))
            .ToListAsync(cancellationToken);

    private async Task<TrashResult> BringBackAsync(
        Guid userId, Guid id, Guid? expectedBatchId, CancellationToken cancellationToken)
    {
        var itemId = await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking()
            .Where(e => e.Id == id && e.UserId == userId && e.DeletedAt != null)
            .Select(e => e.ItemId)
            .FirstOrDefaultAsync(cancellationToken);

        // Khóa mục trước bản ghi lỗi (BR-23). Mục không dùng được thì bỏ liên kết để không trỏ vào mục đã xóa (TC-165).
        var linkedItemId = itemId is { } linked && await itemLookup.LockSharedIfActiveAsync(userId, linked, cancellationToken)
            ? itemId
            : null;

        var locked = await db.Database
            .SqlQuery<TrashedLinkRow>(
                $"SELECT item_id, deleted_batch_id FROM error_logs WHERE id = {id} AND user_id = {userId} AND deleted_at IS NOT NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);
        if (locked.Count == 0 || (expectedBatchId is not null && locked[0].DeletedBatchId != expectedBatchId))
        {
            return TrashResult.Gone;
        }

        // Không đổi updated_at, row_version để bản ghi lỗi về đúng vị trí cũ trong danh sách.
        await db.ErrorLogs.IgnoreQueryFilters()
            .Where(e => e.Id == id && e.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(e => e.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(e => e.DeletedBatchId, (Guid?)null)
                .SetProperty(e => e.ItemId, locked[0].ItemId is null ? null : linkedItemId), cancellationToken);

        return new TrashResult(TrashStatus.Ok, BatchId: locked[0].DeletedBatchId);
    }

    private sealed record TrashedErrorLogRow(Guid Id, string SymptomPreview, DateTimeOffset DeletedAt);

    private sealed record TrashedLinkRow(Guid? ItemId, Guid? DeletedBatchId);
}
