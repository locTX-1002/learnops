using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Phần trăm hoàn thành tính lại sau mỗi thao tác với mục; null khi không còn mục nào để tính (BR-21).</summary>
internal static class ItemProgress
{
    public static async Task<int?> GetWeekPercentAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken)
    {
        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.WeekId == weekId && i.UserId == userId)
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Total = g.Count(),
                Done = g.Count(i => i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        return RoadmapProgress.CalculatePercent(stats?.Done ?? 0, stats?.Total ?? 0);
    }

    public static async Task<(int? WeekPercent, int? RoadmapPercent)> GetProgressAsync(
        this LearnOpsDbContext db, Guid userId, ItemPlace place, CancellationToken cancellationToken)
    {
        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == place.RoadmapId && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId))
            .GroupBy(_ => 1)
            .Select(g => new
            {
                RoadmapTotal = g.Count(),
                RoadmapDone = g.Count(i => i.Status == ItemStatus.Done),
                WeekTotal = g.Count(i => i.WeekId == place.WeekId),
                WeekDone = g.Count(i => i.WeekId == place.WeekId && i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        return (
            RoadmapProgress.CalculatePercent(stats?.WeekDone ?? 0, stats?.WeekTotal ?? 0),
            RoadmapProgress.CalculatePercent(stats?.RoadmapDone ?? 0, stats?.RoadmapTotal ?? 0));
    }
}
