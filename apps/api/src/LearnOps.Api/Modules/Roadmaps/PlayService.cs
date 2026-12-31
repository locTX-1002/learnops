using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Lưu và đọc lượt chơi của bài học (FR-19). Không đụng trạng thái bài: người học tự bấm "Xong bài" (BR-61).</summary>
public sealed class PlayService(
    LearnOpsDbContext db,
    TimeProvider time,
    RoadmapTemplateCatalog templateCatalog)
{
    /// <summary>Trả null khi bài không có màn chơi, đã vào thùng rác, hoặc của người khác.</summary>
    public async Task<PlayResponse?> SaveAsync(
        Guid userId,
        Guid itemId,
        Guid playId,
        IReadOnlyList<PlayResult> results,
        IReadOnlyList<int>? track,
        CancellationToken cancellationToken = default)
    {
        var resultsJson = PlayPolicy.Serialize(results);
        var heights = track?.Select(h => (short)h).ToArray();
        var now = time.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa lộ trình trước (BR-23) để bài không bị xóa hẳn giữa lúc kiểm và lúc ghi.
        var target = await (
            from i in db.Items.AsNoTracking()
            join r in db.Roadmaps.AsNoTracking() on i.RoadmapId equals r.Id
            where i.Id == itemId && i.UserId == userId
            select new { i.RoadmapId, i.Title, i.PlayKey, r.TemplateId })
            .FirstOrDefaultAsync(cancellationToken);
        if (target is null || await db.LockItemRoadmapAsync(userId, itemId, target.RoadmapId, cancellationToken) is null)
        {
            return null;
        }

        if (target.PlayKey is null)
        {
            var resolved = templateCatalog.ResolvePlayKey(target.TemplateId, target.Title);
            if (resolved is not null)
            {
                await db.Database.ExecuteSqlAsync(
                    $"""
                    UPDATE items
                    SET play_key = {resolved}
                    WHERE id = {itemId} AND user_id = {userId} AND deleted_at IS NULL AND play_key IS NULL
                    """,
                    cancellationToken);
            }
        }

        // Gửi lại cùng mã thì giữ lượt đã lưu; mã trùng của người khác thì không ghi gì và trả null bên dưới.
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO item_plays (id, item_id, user_id, play_key, results, track, finished_at)
            SELECT {playId}, i.id, i.user_id, i.play_key, {resultsJson}::jsonb, {heights}::smallint[], {now}
            FROM items i
            JOIN weeks w ON w.id = i.week_id AND w.deleted_at IS NULL
            WHERE i.id = {itemId} AND i.user_id = {userId} AND i.deleted_at IS NULL AND i.play_key IS NOT NULL
            ON CONFLICT (id) DO NOTHING
            """,
            cancellationToken);

        var saved = await Live(userId, itemId).FirstOrDefaultAsync(p => p.Id == playId, cancellationToken);
        if (saved is null)
        {
            return null;
        }

        var kept = Live(userId, itemId)
            .OrderByDescending(p => p.FinishedAt).ThenByDescending(p => p.Id)
            .Take(PlayPolicy.KeptPlaysPerItem)
            .Select(p => p.Id);
        await db.ItemPlays
            .Where(p => p.ItemId == itemId && p.UserId == userId && !kept.Contains(p.Id))
            .ExecuteDeleteAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlayPolicy.ToResponse(saved);
    }

    public async Task<PlayResponse?> GetLatestAsync(Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        var play = await Live(userId, itemId)
            .OrderByDescending(p => p.FinishedAt).ThenByDescending(p => p.Id)
            .FirstOrDefaultAsync(cancellationToken);
        return play is null ? null : PlayPolicy.ToResponse(play);
    }

    private IQueryable<ItemPlay> Live(Guid userId, Guid itemId) =>
        db.ItemPlays.AsNoTracking()
            .Where(p => p.ItemId == itemId && p.UserId == userId
                && db.Items.Any(i => i.Id == p.ItemId
                    && db.Weeks.Any(w => w.Id == i.WeekId)
                    && db.Roadmaps.Any(r => r.Id == i.RoadmapId)));
}
