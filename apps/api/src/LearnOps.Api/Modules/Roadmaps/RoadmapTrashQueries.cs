using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Các câu đọc Thùng rác của lộ trình, tuần, mục: danh sách, tìm lô để hoàn tác, dòng quá hạn (FR-13).</summary>
internal static class RoadmapTrashQueries
{
    public static async Task<IReadOnlyList<TrashEntry>> ListRoadmapTrashAsync(
        this LearnOpsDbContext db, Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken)
    {
        var typeFilter = type?.ToString();
        var before = cursor?.UpdatedAt;
        var beforeId = cursor?.Id;

        // Dòng gốc của lô: lộ trình; tuần không đi cùng lô lộ trình; mục không đi cùng lô lộ trình hay tuần.
        var rows = await db.Database
            .SqlQuery<TrashRow>(
                $"""
                WITH roots AS (
                    SELECT 'Roadmap' AS type, r.id, r.title::text AS title, r.deleted_at, r.deleted_batch_id
                    FROM roadmaps r
                    WHERE r.user_id = {userId} AND r.deleted_at IS NOT NULL
                    UNION ALL
                    SELECT 'Week', w.id, w.name::text, w.deleted_at, w.deleted_batch_id
                    FROM weeks w
                    WHERE w.user_id = {userId} AND w.deleted_at IS NOT NULL
                      AND NOT EXISTS (
                          SELECT 1 FROM roadmaps r WHERE r.id = w.roadmap_id AND r.deleted_batch_id = w.deleted_batch_id)
                    UNION ALL
                    SELECT 'Item', i.id, i.title::text, i.deleted_at, i.deleted_batch_id
                    FROM items i
                    WHERE i.user_id = {userId} AND i.deleted_at IS NOT NULL
                      AND NOT EXISTS (
                          SELECT 1 FROM roadmaps r WHERE r.id = i.roadmap_id AND r.deleted_batch_id = i.deleted_batch_id)
                      AND NOT EXISTS (
                          SELECT 1 FROM weeks w WHERE w.id = i.week_id AND w.deleted_batch_id = i.deleted_batch_id)
                ),
                page AS (
                    SELECT *
                    FROM roots
                    WHERE ({typeFilter}::text IS NULL OR type = {typeFilter}::text)
                      AND ({before}::timestamptz IS NULL OR (deleted_at, id) < ({before}::timestamptz, {beforeId}::uuid))
                    ORDER BY deleted_at DESC, id DESC
                    LIMIT {take}
                )
                SELECT p.type,
                       p.id,
                       p.title,
                       p.deleted_at,
                       CASE p.type
                           WHEN 'Roadmap' THEN (SELECT count(*)::int FROM items i WHERE i.roadmap_id = p.id AND i.deleted_batch_id = p.deleted_batch_id)
                           WHEN 'Week' THEN (SELECT count(*)::int FROM items i WHERE i.week_id = p.id AND i.deleted_batch_id = p.deleted_batch_id)
                       END AS child_count,
                       CASE p.type
                           WHEN 'Roadmap' THEN (SELECT count(*)::int FROM weeks w WHERE w.roadmap_id = p.id)
                       END AS purge_week_count,
                       CASE p.type
                           WHEN 'Roadmap' THEN (SELECT count(*)::int FROM items i WHERE i.roadmap_id = p.id)
                           WHEN 'Week' THEN (SELECT count(*)::int FROM items i WHERE i.week_id = p.id)
                       END AS purge_item_count
                FROM page p
                ORDER BY p.deleted_at DESC, p.id DESC
                """)
            .ToListAsync(cancellationToken);

        return [.. rows.Select(r => new TrashEntry(
            Enum.Parse<ActivityEntityType>(r.Type), r.Id, r.Title, r.ChildCount, r.PurgeWeekCount, r.PurgeItemCount, r.DeletedAt))];
    }

    public static async Task<TrashBatch?> FindRoadmapTrashBatchAsync(
        this LearnOpsDbContext db, Guid userId, Guid batchId, CancellationToken cancellationToken)
    {
        var rows = await db.Database
            .SqlQuery<BatchRow>(
                $"""
                SELECT 'Roadmap' AS type, 1 AS depth, id, id AS roadmap_id, deleted_at
                FROM roadmaps
                WHERE user_id = {userId} AND deleted_batch_id = {batchId} AND deleted_at IS NOT NULL
                UNION ALL
                SELECT 'Week', 2, id, roadmap_id, deleted_at
                FROM weeks
                WHERE user_id = {userId} AND deleted_batch_id = {batchId} AND deleted_at IS NOT NULL
                UNION ALL
                SELECT 'Item', 3, id, roadmap_id, deleted_at
                FROM items
                WHERE user_id = {userId} AND deleted_batch_id = {batchId} AND deleted_at IS NOT NULL
                ORDER BY depth
                LIMIT 1
                """)
            .ToListAsync(cancellationToken);

        return rows.Count == 0
            ? null
            : new TrashBatch(batchId, Enum.Parse<ActivityEntityType>(rows[0].Type), rows[0].Id, rows[0].RoadmapId, rows[0].DeletedAt);
    }

    public static async Task<IReadOnlyList<ExpiredTrash>> ListExpiredRoadmapTrashAsync(
        this LearnOpsDbContext db, DateTimeOffset deletedBefore, CancellationToken cancellationToken)
    {
        // Cùng định nghĩa dòng gốc với danh sách ở trên; dòng con đi cùng lô bị xóa theo khóa ngoại.
        var rows = await db.Database
            .SqlQuery<ExpiredRow>(
                $"""
                SELECT 'Roadmap' AS type, r.id, r.user_id, r.deleted_at
                FROM roadmaps r
                WHERE r.deleted_at < {deletedBefore}
                UNION ALL
                SELECT 'Week', w.id, w.user_id, w.deleted_at
                FROM weeks w
                WHERE w.deleted_at < {deletedBefore}
                  AND NOT EXISTS (
                      SELECT 1 FROM roadmaps r WHERE r.id = w.roadmap_id AND r.deleted_batch_id = w.deleted_batch_id)
                UNION ALL
                SELECT 'Item', i.id, i.user_id, i.deleted_at
                FROM items i
                WHERE i.deleted_at < {deletedBefore}
                  AND NOT EXISTS (
                      SELECT 1 FROM roadmaps r WHERE r.id = i.roadmap_id AND r.deleted_batch_id = i.deleted_batch_id)
                  AND NOT EXISTS (
                      SELECT 1 FROM weeks w WHERE w.id = i.week_id AND w.deleted_batch_id = i.deleted_batch_id)
                ORDER BY deleted_at, id
                """)
            .ToListAsync(cancellationToken);

        return [.. rows.Select(r => new ExpiredTrash(r.UserId, Enum.Parse<ActivityEntityType>(r.Type), r.Id))];
    }

    private sealed record TrashRow(
        string Type, Guid Id, string? Title, DateTimeOffset DeletedAt, int? ChildCount, int? PurgeWeekCount, int? PurgeItemCount);

    private sealed record ExpiredRow(string Type, Guid Id, Guid UserId, DateTimeOffset DeletedAt);

    private sealed record BatchRow(string Type, Guid Id, Guid RoadmapId, DateTimeOffset DeletedAt);
}
