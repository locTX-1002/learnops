using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Tạo, tự lưu và xóa mềm bản ghi lỗi của đúng chủ sở hữu (FR-04, FR-13, BR-23, BR-31, BR-36, NFR-02).</summary>
public sealed class ErrorLogService(
    LearnOpsDbContext db,
    IItemReferenceLookup itemLookup,
    IActivityLog activityLog,
    TimeProvider time)
{
    public async Task<CreateErrorLogResult> CreateAsync(
        Guid userId,
        string normalizedSymptom,
        string? rootCauseMd,
        string? fixMd,
        IReadOnlyList<string> sortedTags,
        Guid? itemId,
        CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Thứ tự khóa cố định: items (FOR SHARE) trước khi ghi error_logs và khóa tags theo tên tăng dần (BR-23).
        if (itemId.HasValue && !await itemLookup.LockSharedIfActiveAsync(userId, itemId.Value, cancellationToken))
        {
            await tx.RollbackAsync(cancellationToken);
            return new CreateErrorLogResult.ItemNotFound();
        }

        var now = time.GetUtcNow();
        var errorLog = new ErrorLog
        {
            UserId = userId,
            Symptom = normalizedSymptom,
            RootCauseMd = rootCauseMd,
            FixMd = fixMd,
            ItemId = itemId,
            RowVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.ErrorLogs.Add(errorLog);
        await db.SaveChangesAsync(cancellationToken);

        if (sortedTags.Count > 0)
        {
            var tagIds = await db.ResolveAndLockTagsAsync(userId, sortedTags, now, cancellationToken);
            foreach (var tagId in tagIds)
            {
                db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = errorLog.Id, TagId = tagId });
            }

            await db.SaveChangesAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return new CreateErrorLogResult.Created(new CreateErrorLogResponse(errorLog.Id, errorLog.RowVersion, errorLog.CreatedAt));
    }

    public async Task<SaveErrorLogResult> SaveAsync(
        Guid userId,
        Guid errorLogId,
        string normalizedSymptom,
        string? rootCauseMd,
        string? fixMd,
        IReadOnlyList<string> sortedTags,
        Guid? requestedItemId,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Thứ tự khóa cố định: items (FOR SHARE) -> error_logs (FOR NO KEY UPDATE) -> tags theo tên tăng dần (BR-23).
        Guid? effectiveItemId = requestedItemId;
        if (requestedItemId.HasValue && !await itemLookup.LockSharedIfActiveAsync(userId, requestedItemId.Value, cancellationToken))
        {
            effectiveItemId = null;
        }

        var lockedRows = await db.Database
            .SqlQueryRaw<ErrorLogLockedRow>(
                """
                SELECT symptom,
                       root_cause_md,
                       fix_md,
                       item_id,
                       row_version,
                       updated_at
                FROM error_logs
                WHERE id = @id
                  AND user_id = @userId
                  AND deleted_at IS NULL
                FOR NO KEY UPDATE
                """,
                new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = errorLogId },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId })
            .ToListAsync(cancellationToken);

        if (lockedRows.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveErrorLogResult.NotFound();
        }

        var current = lockedRows[0];
        var currentTags = await db.Database
            .SqlQueryRaw<ExistingTagRow>(
                """
                SELECT t.id AS tag_id,
                       t.name
                FROM error_log_tags AS elt
                JOIN tags AS t ON t.id = elt.tag_id
                WHERE elt.error_log_id = @errorLogId
                  AND t.user_id = @userId
                ORDER BY t.name ASC
                """,
                new NpgsqlParameter("errorLogId", NpgsqlDbType.Uuid) { Value = errorLogId },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId })
            .ToListAsync(cancellationToken);

        var currentTagNames = currentTags.Select(t => t.Name).ToArray();
        if (IsSameContent(current, currentTagNames, normalizedSymptom, rootCauseMd, fixMd, effectiveItemId, sortedTags))
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveErrorLogResult.Saved(new SaveErrorLogResponse(
                errorLogId,
                current.ItemId,
                current.RowVersion,
                current.UpdatedAt));
        }

        // Đã giữ khóa dòng nên lệch phiên bản trả 409 ngay, không chạy UPDATE thừa.
        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveErrorLogResult.Conflict(current.RowVersion);
        }

        var now = time.GetUtcNow();

        // Chỉ xóa trắng 3 cột dấu vết gỡ liên kết khi item_id thật sự đổi so với DB (TC-189a).
        var updated = await db.Database.ExecuteSqlRawAsync(
            """
            UPDATE error_logs
            SET symptom = @symptom,
                root_cause_md = @rootCauseMd,
                fix_md = @fixMd,
                item_id = @effectiveItemId,
                unlinked_batch_id = CASE WHEN item_id IS DISTINCT FROM @effectiveItemId THEN NULL ELSE unlinked_batch_id END,
                prev_item_id      = CASE WHEN item_id IS DISTINCT FROM @effectiveItemId THEN NULL ELSE prev_item_id END,
                unlinked_at       = CASE WHEN item_id IS DISTINCT FROM @effectiveItemId THEN NULL ELSE unlinked_at END,
                row_version = row_version + 1,
                updated_at = @now
            WHERE id = @id
              AND user_id = @userId
              AND deleted_at IS NULL
              AND row_version = @expectedVersion
            """,
            [
                new NpgsqlParameter("symptom", NpgsqlDbType.Text) { Value = normalizedSymptom },
                new NpgsqlParameter("rootCauseMd", NpgsqlDbType.Text) { Value = (object?)rootCauseMd ?? DBNull.Value },
                new NpgsqlParameter("fixMd", NpgsqlDbType.Text) { Value = (object?)fixMd ?? DBNull.Value },
                new NpgsqlParameter("effectiveItemId", NpgsqlDbType.Uuid) { Value = (object?)effectiveItemId ?? DBNull.Value },
                new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now.ToUniversalTime() },
                new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = errorLogId },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("expectedVersion", NpgsqlDbType.Integer) { Value = expectedVersion },
            ],
            cancellationToken);

        if (updated != 1)
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveErrorLogResult.Conflict(current.RowVersion);
        }

        var incomingSet = sortedTags.ToHashSet(StringComparer.Ordinal);
        var currentSet = currentTagNames.ToHashSet(StringComparer.Ordinal);
        var removedTagIds = currentTags.Where(t => !incomingSet.Contains(t.Name)).Select(t => t.TagId).ToArray();
        var tagsToAdd = sortedTags.Where(name => !currentSet.Contains(name)).ToArray();

        if (removedTagIds.Length > 0)
        {
            await db.ErrorLogTags
                .Where(elt => elt.ErrorLogId == errorLogId && removedTagIds.Contains(elt.TagId))
                .ExecuteDeleteAsync(cancellationToken);
        }

        if (tagsToAdd.Length > 0)
        {
            var addedTagIds = await db.ResolveAndLockTagsAsync(userId, tagsToAdd, now, cancellationToken);
            foreach (var tagId in addedTagIds)
            {
                db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = errorLogId, TagId = tagId });
            }

            await db.SaveChangesAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return new SaveErrorLogResult.Saved(new SaveErrorLogResponse(errorLogId, effectiveItemId, expectedVersion + 1, now));
    }

    public async Task<DeleteErrorLogResponse?> DeleteAsync(
        Guid userId, Guid errorLogId, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var locked = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM error_logs WHERE id = {errorLogId} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (locked.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        // Không đổi updated_at, row_version và giữ liên kết tag (BR-36); xóa trắng 3 cột dấu vết gỡ liên kết.
        var updated = await db.ErrorLogs
            .Where(e => e.Id == errorLogId && e.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(e => e.DeletedAt, now)
                .SetProperty(e => e.DeletedBatchId, batchId)
                .SetProperty(e => e.UnlinkedBatchId, (Guid?)null)
                .SetProperty(e => e.PrevItemId, (Guid?)null)
                .SetProperty(e => e.UnlinkedAt, (DateTimeOffset?)null), cancellationToken);

        if (updated != 1)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        // Nhật ký chỉ ghi mã lô, tuyệt đối không ghi nội dung lỗi hay tag (NFR-07).
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.ErrorLog,
            errorLogId,
            ActivityAction.Deleted,
            After: new ErrorLogDeleteSnapshot(batchId),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new DeleteErrorLogResponse(batchId, now.AddSeconds(ErrorLogPolicy.UndoWindowSeconds));
    }

    private static bool IsSameContent(
        ErrorLogLockedRow current,
        string[] currentTagNames,
        string incomingSymptom,
        string? incomingRootCauseMd,
        string? incomingFixMd,
        Guid? incomingItemId,
        IReadOnlyList<string> incomingSortedTags) =>
        string.Equals(current.Symptom, incomingSymptom, StringComparison.Ordinal)
        && string.Equals(current.RootCauseMd, incomingRootCauseMd, StringComparison.Ordinal)
        && string.Equals(current.FixMd, incomingFixMd, StringComparison.Ordinal)
        && current.ItemId == incomingItemId
        && ErrorLogPolicy.HasSameTags(currentTagNames, incomingSortedTags);

    private sealed record ErrorLogLockedRow(
        string Symptom,
        string? RootCauseMd,
        string? FixMd,
        Guid? ItemId,
        int RowVersion,
        DateTimeOffset UpdatedAt);

    private sealed record ExistingTagRow(Guid TagId, string Name);
}
