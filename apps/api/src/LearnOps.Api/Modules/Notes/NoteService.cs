using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.Notes;

/// <summary>Tìm, tạo, xem, tự lưu và xóa mềm ghi chú của đúng chủ sở hữu (FR-05, FR-13, BR-23, BR-25, NFR-02).</summary>
public sealed class NoteService(
    LearnOpsDbContext db,
    IItemReferenceLookup itemLookup,
    IActivityLog activityLog,
    TimeProvider time)
{
    public async Task<NoteListResponse> ListAsync(
        Guid userId,
        string? normalizedQuery,
        Guid? itemId,
        int limit,
        NoteCursor? cursor,
        CancellationToken cancellationToken = default)
    {
        IReadOnlyDictionary<Guid, string>? prefetchedTitles = null;
        if (itemId.HasValue)
        {
            prefetchedTitles = await itemLookup.GetTitlesAsync(userId, [itemId.Value], cancellationToken);
            if (!prefetchedTitles.ContainsKey(itemId.Value))
            {
                // Mục không tồn tại, đã xóa hoặc của người khác đều trả danh sách rỗng để không lộ tồn tại.
                return new NoteListResponse([], null);
            }
        }

        var parameters = new List<NpgsqlParameter>
        {
            new("userId", NpgsqlDbType.Uuid) { Value = userId },
            new("take", NpgsqlDbType.Integer) { Value = limit + 1 },
        };

        var filters = new List<string>
        {
            "n.user_id = @userId",
            "n.deleted_at IS NULL",
        };

        if (itemId.HasValue)
        {
            filters.Add("n.item_id = @itemId");
            parameters.Add(new("itemId", NpgsqlDbType.Uuid) { Value = itemId.Value });
        }

        if (cursor.HasValue)
        {
            filters.Add("(n.updated_at, n.id) < (@cursorUpdatedAt, @cursorId)");
            parameters.Add(new("cursorUpdatedAt", NpgsqlDbType.TimestampTz) { Value = cursor.Value.UpdatedAt.ToUniversalTime() });
            parameters.Add(new("cursorId", NpgsqlDbType.Uuid) { Value = cursor.Value.Id });
        }

        if (normalizedQuery is not null)
        {
            // Ghép tsquery trong PostgreSQL từ lexeme đã tách và escape nháy đơn/backslash; không nối chuỗi từ q.
            filters.Add("""
                n.search_vector @@ (
                    SELECT string_agg(
                        '''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || ''''
                        || CASE WHEN char_length(lexeme) >= 2 THEN ':*' ELSE '' END,
                        ' & '
                    )::tsquery
                    FROM unnest(to_tsvector('simple', immutable_unaccent(@q))) AS t(lexeme, positions, weights)
                )
                """);
            parameters.Add(new("q", NpgsqlDbType.Text) { Value = normalizedQuery });
        }

        var sql = $"""
            SELECT n.id,
                   n.title,
                   left(ltrim(n.content_md, E' \t\r\n'), {NotePolicy.ContentPreviewChars}) AS content_preview,
                   n.item_id,
                   n.updated_at
            FROM notes AS n
            WHERE {string.Join(" AND ", filters)}
            ORDER BY n.updated_at DESC, n.id DESC
            LIMIT @take
            """;

        var rows = await db.Database
            .SqlQueryRaw<NoteListRow>(sql, [.. parameters])
            .ToListAsync(cancellationToken);

        var hasMore = rows.Count > limit;
        if (hasMore)
        {
            rows = rows.Take(limit).ToList();
        }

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

        var items = rows.Select(r =>
        {
            var preview = NotePolicy.BuildListPreview(r.Title, r.ContentPreview);
            var itemTitle = r.ItemId.HasValue ? itemTitles.GetValueOrDefault(r.ItemId.Value) : null;
            return new NoteListItemResponse(
                r.Id,
                preview.DisplayTitle,
                preview.HasTitle,
                preview.Excerpt,
                itemTitle,
                r.UpdatedAt);
        }).ToList();

        var nextCursor = hasMore && rows.Count > 0
            ? NotePolicy.EncodeCursor(rows[^1].UpdatedAt, rows[^1].Id)
            : null;

        return new NoteListResponse(items, nextCursor);
    }

    public async Task<CreateNoteResult> CreateAsync(
        Guid userId,
        string? normalizedTitle,
        string contentMd,
        Guid? itemId,
        CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        if (itemId.HasValue && !await itemLookup.LockSharedIfActiveAsync(userId, itemId.Value, cancellationToken))
        {
            await tx.RollbackAsync(cancellationToken);
            return new CreateNoteResult.ItemNotFound();
        }

        // Lấy giờ sau khi có khóa để thứ tự thời điểm khớp thứ tự ghi.
        var now = time.GetUtcNow();
        var note = new Note
        {
            UserId = userId,
            Title = normalizedTitle,
            ContentMd = contentMd,
            ItemId = itemId,
            RowVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Notes.Add(note);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new CreateNoteResult.Created(new CreateNoteResponse(note.Id, note.RowVersion, note.CreatedAt));
    }

    public async Task<NoteDetailResponse?> GetAsync(
        Guid userId, Guid noteId, CancellationToken cancellationToken = default)
    {
        var note = await db.Notes.AsNoTracking()
            .Where(n => n.Id == noteId && n.UserId == userId)
            .Select(n => new
            {
                n.Id,
                n.Title,
                n.ContentMd,
                n.ItemId,
                n.RowVersion,
                n.CreatedAt,
                n.UpdatedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (note is null)
        {
            return null;
        }

        string? itemTitle = null;
        if (note.ItemId.HasValue)
        {
            var titles = await itemLookup.GetTitlesAsync(userId, [note.ItemId.Value], cancellationToken);
            itemTitle = titles.GetValueOrDefault(note.ItemId.Value);
        }

        return new NoteDetailResponse(
            note.Id,
            note.Title,
            note.ContentMd,
            note.ItemId,
            note.RowVersion,
            note.CreatedAt,
            note.UpdatedAt,
            itemTitle);
    }

    public async Task<SaveNoteResult> SaveAsync(
        Guid userId,
        Guid noteId,
        string? normalizedTitle,
        string contentMd,
        Guid? requestedItemId,
        int expectedVersion,
        bool overwrite,
        CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Thứ tự khóa cố định: items (FOR SHARE) trước notes (FOR NO KEY UPDATE) để tránh kẹt chéo với xóa mục.
        Guid? effectiveItemId = requestedItemId;
        if (requestedItemId.HasValue && !await itemLookup.LockSharedIfActiveAsync(userId, requestedItemId.Value, cancellationToken))
        {
            effectiveItemId = null;
        }

        var lockedRows = await db.Database
            .SqlQueryRaw<NoteLockedRow>(
                """
                SELECT title,
                       content_md,
                       item_id,
                       row_version,
                       updated_at
                FROM notes
                WHERE id = @id
                  AND user_id = @userId
                  AND deleted_at IS NULL
                FOR NO KEY UPDATE
                """,
                new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = noteId },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId })
            .ToListAsync(cancellationToken);

        if (lockedRows.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveNoteResult.NotFound();
        }

        var current = lockedRows[0];
        if (IsSameContent(current.Title, current.ContentMd, current.ItemId, normalizedTitle, contentMd, effectiveItemId))
        {
            await tx.RollbackAsync(cancellationToken);
            return new SaveNoteResult.Saved(new SaveNoteResponse(
                noteId,
                current.Title,
                current.ItemId,
                current.RowVersion,
                current.UpdatedAt));
        }

        var now = time.GetUtcNow();

        // Chỉ xóa trắng 3 cột dấu vết gỡ liên kết khi item_id thật sự đổi so với DB (TC-175a).
        var updated = await db.Database.ExecuteSqlRawAsync(
            """
            UPDATE notes
            SET title = @title,
                content_md = @contentMd,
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
                new NpgsqlParameter("title", NpgsqlDbType.Varchar) { Value = (object?)normalizedTitle ?? DBNull.Value },
                new NpgsqlParameter("contentMd", NpgsqlDbType.Text) { Value = contentMd },
                new NpgsqlParameter("effectiveItemId", NpgsqlDbType.Uuid) { Value = (object?)effectiveItemId ?? DBNull.Value },
                new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now.ToUniversalTime() },
                new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = noteId },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("expectedVersion", NpgsqlDbType.Integer) { Value = expectedVersion },
            ],
            cancellationToken);

        if (updated == 1)
        {
            var newVersion = expectedVersion + 1;
            if (overwrite)
            {
                // Nhật ký ghi đè chỉ giữ siêu dữ liệu, tuyệt đối không lưu tiêu đề hay nội dung ghi chú (NFR-07).
                activityLog.Record(new ActivityEntry(
                    userId,
                    ActivityEntityType.Note,
                    noteId,
                    ActivityAction.Overwritten,
                    Before: new NoteOverwriteSnapshot(current.RowVersion, current.ItemId),
                    After: new NoteOverwriteSnapshot(newVersion, effectiveItemId),
                    OccurredAt: now));
                await db.SaveChangesAsync(cancellationToken);
            }

            await tx.CommitAsync(cancellationToken);
            return new SaveNoteResult.Saved(new SaveNoteResponse(
                noteId,
                normalizedTitle,
                effectiveItemId,
                newVersion,
                now));
        }

        await tx.RollbackAsync(cancellationToken);

        var latest = await db.Notes.AsNoTracking()
            .Where(n => n.Id == noteId && n.UserId == userId)
            .Select(n => new
            {
                n.Title,
                n.ContentMd,
                n.ItemId,
                n.RowVersion,
                n.UpdatedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (latest is null)
        {
            return new SaveNoteResult.NotFound();
        }

        if (IsSameContent(latest.Title, latest.ContentMd, latest.ItemId, normalizedTitle, contentMd, effectiveItemId))
        {
            return new SaveNoteResult.Saved(new SaveNoteResponse(
                noteId,
                latest.Title,
                latest.ItemId,
                latest.RowVersion,
                latest.UpdatedAt));
        }

        string? latestItemTitle = null;
        if (latest.ItemId.HasValue)
        {
            var titles = await itemLookup.GetTitlesAsync(userId, [latest.ItemId.Value], cancellationToken);
            latestItemTitle = titles.GetValueOrDefault(latest.ItemId.Value);
        }

        return new SaveNoteResult.Conflict(
            latest.RowVersion,
            new NoteServerSnapshot(
                latest.Title,
                latest.ContentMd,
                latest.ItemId,
                latestItemTitle,
                latest.RowVersion,
                latest.UpdatedAt));
    }

    public async Task<DeleteNoteResponse?> DeleteAsync(
        Guid userId, Guid noteId, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var locked = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM notes WHERE id = {noteId} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (locked.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        // Không đổi updated_at và row_version để hoàn tác trả ghi chú về đúng vị trí cũ; xóa trắng dấu vết gỡ liên kết.
        var updated = await db.Notes
            .Where(n => n.Id == noteId && n.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.DeletedAt, now)
                .SetProperty(n => n.DeletedBatchId, batchId)
                .SetProperty(n => n.UnlinkedBatchId, (Guid?)null)
                .SetProperty(n => n.PrevItemId, (Guid?)null)
                .SetProperty(n => n.UnlinkedAt, (DateTimeOffset?)null), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Note,
            noteId,
            ActivityAction.Deleted,
            After: new NoteDeleteSnapshot(batchId),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new DeleteNoteResponse(batchId, now.AddSeconds(NotePolicy.UndoWindowSeconds));
    }

    private static bool IsSameContent(
        string? existingTitle,
        string existingContent,
        Guid? existingItemId,
        string? incomingTitle,
        string incomingContent,
        Guid? incomingItemId) =>
        string.Equals(existingTitle, incomingTitle, StringComparison.Ordinal)
        && string.Equals(existingContent, incomingContent, StringComparison.Ordinal)
        && existingItemId == incomingItemId;

    private sealed record NoteListRow(Guid Id, string? Title, string ContentPreview, Guid? ItemId, DateTimeOffset UpdatedAt);

    private sealed record NoteLockedRow(string? Title, string ContentMd, Guid? ItemId, int RowVersion, DateTimeOffset UpdatedAt);
}
