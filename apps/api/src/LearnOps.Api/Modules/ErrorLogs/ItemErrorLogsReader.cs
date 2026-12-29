using LearnOps.Api.Common;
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
            LIMIT {IItemErrorLogsReader.MaxItems}
            """;

        var rows = await db.Database
            .SqlQueryRaw<ErrorLogSummaryRow>(
                sql,
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                new NpgsqlParameter("itemId", NpgsqlDbType.Uuid) { Value = itemId })
            .ToListAsync(cancellationToken);

        return rows
            .Select(r => new ItemErrorLogSummary(r.Id, SafeText.TruncateSafe(r.Symptom, MaxSymptomLength)))
            .ToList();
    }

    private sealed record ErrorLogSummaryRow(Guid Id, string Symptom);
}
