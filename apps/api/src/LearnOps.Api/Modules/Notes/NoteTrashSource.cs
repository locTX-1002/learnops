using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

/// <summary>Phần ghi chú của Thùng rác (FR-13). Mọi câu bỏ query filter đều phải tự lọc user_id.</summary>
public sealed class NoteTrashSource(
    LearnOpsDbContext db,
    IItemReferenceLookup itemLookup,
    IReviewCardCleanup reviewCleanup) : ITrashSource
{
    public bool Handles(ActivityEntityType type) => type == ActivityEntityType.Note;

    public async Task<IReadOnlyList<TrashEntry>> ListAsync(
        Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default)
    {
        var before = cursor?.UpdatedAt;
        var beforeId = cursor?.Id;
        var rows = await db.Database
            .SqlQuery<TrashedNoteRow>(
                $"""
                SELECT id,
                       title,
                       left(ltrim(content_md, E' \t\r\n'), {NotePolicy.ContentPreviewChars}) AS content_preview,
                       deleted_at
                FROM notes
                WHERE user_id = {userId}
                  AND deleted_at IS NOT NULL
                  AND ({before}::timestamptz IS NULL OR (deleted_at, id) < ({before}::timestamptz, {beforeId}::uuid))
                ORDER BY deleted_at DESC, id DESC
                LIMIT {take}
                """)
            .ToListAsync(cancellationToken);

        return [.. rows.Select(r => new TrashEntry(
            ActivityEntityType.Note,
            r.Id,
            NotePolicy.BuildDisplayTitle(r.Title, r.ContentPreview),
            null,
            null,
            null,
            r.DeletedAt))];
    }

    public async Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default) =>
        await db.Notes.IgnoreQueryFilters().AsNoTracking()
            .Where(n => n.UserId == userId && n.DeletedBatchId == batchId && n.DeletedAt != null)
            .Select(n => new TrashBatch(batchId, ActivityEntityType.Note, n.Id, null, n.DeletedAt!.Value))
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
        // Khóa ghi chú trước khi xóa thẻ ôn, để ghi chú vừa được khôi phục không bị mất thẻ.
        var deletedAt = await db.Database
            .SqlQuery<DateTimeOffset>(
                $"SELECT deleted_at AS \"Value\" FROM notes WHERE id = {id} AND user_id = {userId} AND deleted_at IS NOT NULL FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (deletedAt.Count == 0 || deletedAt[0] >= deletedBefore)
        {
            return TrashResult.Gone;
        }

        await reviewCleanup.DeleteForNoteQuestionsAsync(userId, id, cancellationToken);
        var deleted = await db.Notes.IgnoreQueryFilters()
            .Where(n => n.Id == id && n.UserId == userId && n.DeletedAt != null
                && (deletedBefore == null || n.DeletedAt < deletedBefore))
            .ExecuteDeleteAsync(cancellationToken);
        return deleted == 0 ? TrashResult.Gone : new TrashResult(TrashStatus.Ok);
    }

    public async Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(
        DateTimeOffset deletedBefore, CancellationToken cancellationToken = default) =>
        await db.Notes.IgnoreQueryFilters().AsNoTracking()
            .Where(n => n.DeletedAt < deletedBefore)
            .OrderBy(n => n.DeletedAt)
            .Select(n => new ExpiredTrash(n.UserId, ActivityEntityType.Note, n.Id))
            .ToListAsync(cancellationToken);

    private async Task<TrashResult> BringBackAsync(
        Guid userId, Guid id, Guid? expectedBatchId, CancellationToken cancellationToken)
    {
        var itemId = await db.Notes.IgnoreQueryFilters().AsNoTracking()
            .Where(n => n.Id == id && n.UserId == userId && n.DeletedAt != null)
            .Select(n => n.ItemId)
            .FirstOrDefaultAsync(cancellationToken);

        // Khóa mục trước ghi chú (BR-23). Mục không dùng được thì bỏ liên kết để không trỏ vào mục đã xóa (TC-165).
        var linkedItemId = itemId is { } linked && await itemLookup.LockSharedIfActiveAsync(userId, linked, cancellationToken)
            ? itemId
            : null;

        var locked = await db.Database
            .SqlQuery<TrashedLinkRow>(
                $"SELECT item_id, deleted_batch_id FROM notes WHERE id = {id} AND user_id = {userId} AND deleted_at IS NOT NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);
        if (locked.Count == 0 || (expectedBatchId is not null && locked[0].DeletedBatchId != expectedBatchId))
        {
            return TrashResult.Gone;
        }

        // Không đổi updated_at, row_version để ghi chú về đúng vị trí cũ trong danh sách.
        await db.Notes.IgnoreQueryFilters()
            .Where(n => n.Id == id && n.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.DeletedAt, (DateTimeOffset?)null)
                .SetProperty(n => n.DeletedBatchId, (Guid?)null)
                .SetProperty(n => n.ItemId, locked[0].ItemId is null ? null : linkedItemId), cancellationToken);

        return new TrashResult(TrashStatus.Ok, BatchId: locked[0].DeletedBatchId);
    }

    private sealed record TrashedNoteRow(Guid Id, string? Title, string ContentPreview, DateTimeOffset DeletedAt);

    private sealed record TrashedLinkRow(Guid? ItemId, Guid? DeletedBatchId);
}
