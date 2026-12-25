using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

public sealed class ItemErrorLogsReader(LearnOpsDbContext db) : IItemErrorLogsReader
{
    private const int MaxSymptomLength = 200;

    public async Task<IReadOnlyList<ItemErrorLogSummary>> ListByItemAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        var sql = $"""
            SELECT e.id,
                   left(e.symptom, {MaxSymptomLength}) AS symptom
            FROM error_logs AS e
            WHERE e.user_id = @userId
              AND e.item_id = @itemId
              AND e.deleted_at IS NULL
            ORDER BY e.created_at DESC, e.id DESC
            """;

        var rows = await db.Database
            .SqlQueryRaw<ErrorLogSummaryRow>(
                sql,
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("itemId", NpgsqlDbType.Uuid) { Value = itemId })
            .ToListAsync(cancellationToken);

        return rows
            .Select(r => new ItemErrorLogSummary(r.Id, TruncateSafe(r.Symptom, MaxSymptomLength)))
            .ToList();
    }

    // Tránh tách đôi cặp surrogate UTF-16 khi emoji nằm sát mốc cắt 200.
    private static string TruncateSafe(string text, int maxLength)
    {
        if (text.Length <= maxLength)
        {
            return text.Length > 0 && char.IsHighSurrogate(text[^1]) ? text[..^1] : text;
        }

        var cut = maxLength;
        if (cut > 0 && char.IsHighSurrogate(text[cut - 1]))
        {
            cut--;
        }

        return text[..cut];
    }

    private sealed record ErrorLogSummaryRow(Guid Id, string Symptom);
}
