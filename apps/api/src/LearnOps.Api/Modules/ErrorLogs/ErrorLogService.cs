using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Tìm, tạo, xem, tự lưu, xóa mềm bản ghi lỗi và gợi ý tag của đúng chủ sở hữu (FR-04, FR-13, BR-23, BR-31, BR-36, NFR-02).</summary>
public sealed class ErrorLogService(
    LearnOpsDbContext db,
    IItemReferenceLookup itemLookup,
    IActivityLog activityLog,
    TimeProvider time)
{
    private const int MaxTagResolveAttempts = 3;

    public async Task<ErrorLogListResponse> ListAsync(
        Guid userId,
        string? normalizedQuery,
        string? normalizedTag,
        Guid? itemId,
        int limit,
        UpdatedAtCursor? cursor,
        CancellationToken cancellationToken = default)
    {
        IReadOnlyDictionary<Guid, string>? prefetchedTitles = null;
        if (itemId.HasValue)
        {
            prefetchedTitles = await itemLookup.GetTitlesAsync(userId, [itemId.Value], cancellationToken);
            if (!prefetchedTitles.ContainsKey(itemId.Value))
            {
                // Mục không tồn tại, đã xóa hoặc của người khác đều trả danh sách rỗng để không lộ tồn tại.
                return new ErrorLogListResponse([], null);
            }
        }

        var parameters = new List<NpgsqlParameter>
        {
            new("userId", NpgsqlDbType.Uuid) { Value = userId },
            new("take", NpgsqlDbType.Integer) { Value = limit + 1 },
        };

        var filters = new List<string>
        {
            "e.user_id = @userId",
            "e.deleted_at IS NULL",
        };

        if (itemId.HasValue)
        {
            filters.Add("e.item_id = @itemId");
            parameters.Add(new("itemId", NpgsqlDbType.Uuid) { Value = itemId.Value });
        }

        if (normalizedTag is not null)
        {
            filters.Add("""
                EXISTS (
                    SELECT 1
                    FROM error_log_tags AS elt
                    JOIN tags AS t ON t.id = elt.tag_id
                    WHERE elt.error_log_id = e.id
                      AND t.user_id = @userId
                      AND t.name = @tag
                )
                """);
            parameters.Add(new("tag", NpgsqlDbType.Varchar) { Value = normalizedTag });
        }

        if (cursor.HasValue)
        {
            filters.Add("(e.updated_at, e.id) < (@cursorUpdatedAt, @cursorId)");
            parameters.Add(new("cursorUpdatedAt", NpgsqlDbType.TimestampTz) { Value = cursor.Value.UpdatedAt.ToUniversalTime() });
            parameters.Add(new("cursorId", NpgsqlDbType.Uuid) { Value = cursor.Value.Id });
        }

        if (normalizedQuery is not null)
        {
            filters.Add(FullTextSearch.PrefixMatchCondition("e", "q"));
            parameters.Add(new("q", NpgsqlDbType.Text) { Value = normalizedQuery });
        }

        var sql = $"""
            SELECT e.id,
                   left(e.symptom, {ErrorLogPolicy.MaxSymptomPreviewLength}) AS symptom,
                   e.item_id,
                   e.updated_at
            FROM error_logs AS e
            WHERE {string.Join(" AND ", filters)}
            ORDER BY e.updated_at DESC, e.id DESC
            LIMIT @take
            """;

        var rows = await db.Database
            .SqlQueryRaw<ErrorLogListRow>(sql, [.. parameters])
            .ToListAsync(cancellationToken);

        var hasMore = rows.Count > limit;
        if (hasMore)
        {
            rows = rows.Take(limit).ToList();
        }

        if (rows.Count == 0)
        {
            return new ErrorLogListResponse([], null);
        }

        var logIds = rows.Select(r => r.Id).ToArray();
        var tagRows = await (
            from elt in db.ErrorLogTags.AsNoTracking()
            join t in db.Tags.AsNoTracking() on elt.TagId equals t.Id
            where logIds.Contains(elt.ErrorLogId) && t.UserId == userId
            orderby t.Name
            select new { elt.ErrorLogId, t.Name })
            .ToListAsync(cancellationToken);

        var tagsByLog = tagRows
            .GroupBy(x => x.ErrorLogId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<string>)g.Select(x => x.Name).ToArray());

        var itemTitles = prefetchedTitles;
        if (itemTitles is null)
        {
            var distinctItemIds = rows
                .Where(r => r.ItemId.HasValue)
                .Select(r => r.ItemId!.Value)
                .Distinct()
                .ToArray();
            itemTitles = await itemLookup.GetTitlesAsync(userId, distinctItemIds, cancellationToken);
        }

        var items = rows.Select(r => new ErrorLogListItemResponse(
            r.Id,
            ErrorLogPolicy.TruncateSymptom(r.Symptom),
            tagsByLog.GetValueOrDefault(r.Id) ?? [],
            r.ItemId.HasValue ? itemTitles.GetValueOrDefault(r.ItemId.Value) : null,
            r.UpdatedAt)).ToList();

        var nextCursor = hasMore
            ? UpdatedAtCursorCodec.Encode(rows[^1].UpdatedAt, rows[^1].Id)
            : null;

        return new ErrorLogListResponse(items, nextCursor);
    }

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
            var tagIds = await ResolveAndLockTagsAsync(userId, sortedTags, now, cancellationToken);
            foreach (var tagId in tagIds)
            {
                db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = errorLog.Id, TagId = tagId });
            }

            await db.SaveChangesAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return new CreateErrorLogResult.Created(new CreateErrorLogResponse(errorLog.Id, errorLog.RowVersion, errorLog.CreatedAt));
    }

    public async Task<ErrorLogDetailResponse?> GetAsync(
        Guid userId, Guid errorLogId, CancellationToken cancellationToken = default)
    {
        var log = await db.ErrorLogs.AsNoTracking()
            .Where(e => e.Id == errorLogId && e.UserId == userId)
            .Select(e => new
            {
                e.Id,
                e.Symptom,
                e.RootCauseMd,
                e.FixMd,
                e.ItemId,
                e.RowVersion,
                e.CreatedAt,
                e.UpdatedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (log is null)
        {
            return null;
        }

        var tags = await (
            from elt in db.ErrorLogTags.AsNoTracking()
            join t in db.Tags.AsNoTracking() on elt.TagId equals t.Id
            where elt.ErrorLogId == errorLogId && t.UserId == userId
            orderby t.Name
            select t.Name)
            .ToListAsync(cancellationToken);

        string? itemTitle = null;
        if (log.ItemId.HasValue)
        {
            var titles = await itemLookup.GetTitlesAsync(userId, [log.ItemId.Value], cancellationToken);
            itemTitle = titles.GetValueOrDefault(log.ItemId.Value);
        }

        return new ErrorLogDetailResponse(
            log.Id,
            log.Symptom,
            log.RootCauseMd,
            log.FixMd,
            tags,
            log.ItemId,
            log.RowVersion,
            log.CreatedAt,
            log.UpdatedAt,
            itemTitle);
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
            var addedTagIds = await ResolveAndLockTagsAsync(userId, tagsToAdd, now, cancellationToken);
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
            .Where(e => e.Id == errorLogId)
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

    public async Task<TagSuggestionResponse> SuggestTagsAsync(
        Guid userId,
        string? normalizedPrefix,
        int limit,
        CancellationToken cancellationToken = default)
    {
        var parameters = new List<NpgsqlParameter>
        {
            new("userId", NpgsqlDbType.Uuid) { Value = userId },
            new("limit", NpgsqlDbType.Integer) { Value = limit },
        };

        var prefixFilter = "";
        if (normalizedPrefix is not null)
        {
            prefixFilter = @"AND t.name LIKE @prefixPattern ESCAPE '\'";
            parameters.Add(new("prefixPattern", NpgsqlDbType.Varchar) { Value = $"{ErrorLogPolicy.EscapeLikePrefix(normalizedPrefix)}%" });
        }

        // INNER JOIN error_log_tags/error_logs tự loại tag mồ côi; FILTER đếm chỉ lỗi chưa xóa (TC-65c, TC-183).
        var sql = $"""
            SELECT t.name,
                   COUNT(e.id) FILTER (WHERE e.deleted_at IS NULL)::int AS usage_count
            FROM tags AS t
            JOIN error_log_tags AS elt ON elt.tag_id = t.id
            JOIN error_logs AS e ON e.id = elt.error_log_id AND e.user_id = t.user_id
            WHERE t.user_id = @userId
              {prefixFilter}
            GROUP BY t.id, t.name
            ORDER BY usage_count DESC, t.name ASC
            LIMIT @limit
            """;

        var rows = await db.Database
            .SqlQueryRaw<TagSuggestionRow>(sql, [.. parameters])
            .ToListAsync(cancellationToken);

        return new TagSuggestionResponse(rows.Select(r => new TagSuggestionItemResponse(r.Name, r.UsageCount)).ToList());
    }

    // Xử lý từng tag theo tên tăng dần để giữ thứ tự khóa với các request đồng thời và job dọn tag mồ côi (TC-166).
    private async Task<List<Guid>> ResolveAndLockTagsAsync(
        Guid userId, IReadOnlyList<string> sortedTagNames, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var ids = new List<Guid>(sortedTagNames.Count);
        foreach (var name in sortedTagNames)
        {
            Guid? tagId = null;
            for (var attempt = 0; attempt < MaxTagResolveAttempts; attempt++)
            {
                await db.Database.ExecuteSqlRawAsync(
                    """
                    INSERT INTO tags (id, user_id, name, created_at)
                    VALUES (@id, @userId, @name, @now)
                    ON CONFLICT (user_id, name) DO NOTHING
                    """,
                    [
                        new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = Guid.CreateVersion7() },
                        new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                        new NpgsqlParameter("name", NpgsqlDbType.Varchar) { Value = name },
                        new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now.ToUniversalTime() },
                    ],
                    cancellationToken);

                var locked = await db.Database
                    .SqlQuery<Guid>(
                        $"""
                        SELECT id AS "Value"
                        FROM tags
                        WHERE user_id = {userId}
                          AND name = {name}
                        FOR KEY SHARE
                        """)
                    .ToListAsync(cancellationToken);

                if (locked.Count > 0)
                {
                    tagId = locked[0];
                    break;
                }
            }

            if (tagId is null)
            {
                throw new InvalidOperationException("Không thể khóa tag sau 3 lượt thử.");
            }

            ids.Add(tagId.Value);
        }

        return ids;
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
        && currentTagNames.AsSpan().SequenceEqual([.. incomingSortedTags], StringComparer.Ordinal);

    private sealed record ErrorLogListRow(Guid Id, string Symptom, Guid? ItemId, DateTimeOffset UpdatedAt);

    private sealed record ErrorLogLockedRow(
        string Symptom,
        string? RootCauseMd,
        string? FixMd,
        Guid? ItemId,
        int RowVersion,
        DateTimeOffset UpdatedAt);

    private sealed record ExistingTagRow(Guid TagId, string Name);

    private sealed record TagSuggestionRow(string Name, int UsageCount);
}
