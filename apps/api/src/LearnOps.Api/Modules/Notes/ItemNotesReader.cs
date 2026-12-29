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

    private sealed record NoteSummaryRow(Guid Id, string? Title, string ContentPreview);
}
