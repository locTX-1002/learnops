using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Tìm và xem bản ghi lỗi, gợi ý tag của đúng chủ sở hữu (FR-04, BR-31, NFR-02).</summary>
public sealed class ErrorLogReader(LearnOpsDbContext db, IItemReferenceLookup itemLookup)
{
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

    private sealed record ErrorLogListRow(Guid Id, string Symptom, Guid? ItemId, DateTimeOffset UpdatedAt);

    private sealed record TagSuggestionRow(string Name, int UsageCount);
}
