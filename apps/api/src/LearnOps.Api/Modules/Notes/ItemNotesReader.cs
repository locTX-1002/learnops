using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.Notes;

public sealed class ItemNotesReader(LearnOpsDbContext db) : IItemNotesReader
{
    public async Task<IReadOnlyList<ItemNoteSummary>> ListByItemAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        // Chỉ cắt đoạn đầu content_md ngay tại DB để không tải ghi chú 200 KB về API.
        var sql = $"""
            SELECT n.id,
                   n.title,
                   left(ltrim(n.content_md, E' \t\r\n'), {NotePolicy.ContentPreviewChars}) AS content_preview
            FROM notes AS n
            WHERE n.user_id = @userId
              AND n.item_id = @itemId
              AND n.deleted_at IS NULL
            ORDER BY n.updated_at DESC, n.id DESC
            LIMIT {IItemNotesReader.MaxItems}
            """;

        var rows = await db.Database
            .SqlQueryRaw<NoteSummaryRow>(
                sql,
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("itemId", NpgsqlDbType.Uuid) { Value = itemId })
            .ToListAsync(cancellationToken);

        return rows
            .Select(r => new ItemNoteSummary(r.Id, NotePolicy.BuildDisplayTitle(r.Title, r.ContentPreview)))
            .ToList();
    }

    public async Task<ILookup<Guid, ItemNoteSummary>> ListByItemsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default)
    {
        if (itemIds.Count == 0)
        {
            return Array.Empty<ItemNoteRow>().ToLookup(r => r.ItemId, _ => new ItemNoteSummary(Guid.Empty, ""));
        }

        var sql = $"""
            SELECT ranked.id, ranked.item_id, ranked.title, ranked.content_preview
            FROM (
                SELECT n.id,
                       n.item_id,
                       n.title,
                       left(ltrim(n.content_md, E' \t\r\n'), {NotePolicy.ContentPreviewChars}) AS content_preview,
                       row_number() OVER (PARTITION BY n.item_id ORDER BY n.updated_at DESC, n.id DESC) AS place
                FROM notes AS n
                WHERE n.user_id = @userId
                  AND n.item_id = ANY (@itemIds)
                  AND n.deleted_at IS NULL
            ) AS ranked
            WHERE ranked.place <= {IItemNotesReader.MaxItems}
            ORDER BY ranked.item_id, ranked.place
            """;

        var rows = await db.Database
            .SqlQueryRaw<ItemNoteRow>(
                sql,
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("itemIds", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = itemIds.ToArray() })
            .ToListAsync(cancellationToken);

        return rows.ToLookup(
            r => r.ItemId,
            r => new ItemNoteSummary(r.Id, NotePolicy.BuildDisplayTitle(r.Title, r.ContentPreview)));
    }

    private sealed record ItemNoteRow(Guid Id, Guid ItemId, string? Title, string ContentPreview);

    private sealed record NoteSummaryRow(Guid Id, string? Title, string ContentPreview);
}
