using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

internal sealed record OutlineItem(Guid Id, Guid WeekId, string Title, ItemStatus Status, int RowVersion);

internal sealed record OutlineWeek(
    Guid Id, int Position, string? Name, WeekHomeworkResponse? Homework, IReadOnlyList<OutlineItem> Items)
{
    public int DoneCount { get; } = Items.Count(i => i.Status == ItemStatus.Done);
}

/// <summary>Bộ khung một lộ trình (tuần, mục, bài tập đang sống) để tính tuần hiện tại, bài nên học tiếp và trạng thái khóa (FR-03, FR-18).</summary>
internal sealed record RoadmapOutline(IReadOnlyList<OutlineWeek> Weeks)
{
    public static readonly RoadmapOutline Empty = new([]);

    public int DoneCount { get; } = Weeks.Sum(w => w.DoneCount);

    public int TotalCount { get; } = Weeks.Sum(w => w.Items.Count);

    /// <summary>
    /// Tuần đầu tiên chưa qua. Nộp hết bài tập mà còn mục bỏ qua thì quay lại tuần đầu tiên còn mục chưa xong.
    /// </summary>
    public OutlineWeek? CurrentWeek { get; } =
        Weeks.FirstOrDefault(w => !DashboardPolicy.IsWeekPassed(w.DoneCount, w.Items.Count, w.Homework))
        ?? Weeks.FirstOrDefault(w => w.DoneCount < w.Items.Count);

    /// <summary>Mục đang làm, rồi mục chưa làm, rồi bài tập của tuần hiện tại; null là không còn gì để học tiếp (BR-57).</summary>
    public NextStepResponse? NextStep
    {
        get
        {
            if (CurrentWeek is not { } week)
            {
                return null;
            }

            var item = week.Items.FirstOrDefault(i => i.Status == ItemStatus.InProgress)
                ?? week.Items.FirstOrDefault(i => i.Status == ItemStatus.Todo);
            if (item is not null)
            {
                return new NextStepResponse(RoadmapPolicy.NextStepItem, item.Id, item.Title, week.Position);
            }

            return week.Homework is { IsSubmitted: false } homework
                ? new NextStepResponse(RoadmapPolicy.NextStepHomework, homework.Id, null, week.Position)
                : null;
        }
    }

    public string Status(DateTimeOffset? pausedAt) => RoadmapPolicy.DetermineStatus(
        pausedAt, DoneCount, TotalCount, Weeks.All(w => w.Homework is not { IsSubmitted: false }));
}

internal static class RoadmapOutlineQueries
{
    /// <summary>Ba câu SQL cho mọi lộ trình cùng lúc, không tăng theo số khóa.</summary>
    public static async Task<IReadOnlyDictionary<Guid, RoadmapOutline>> GetRoadmapOutlinesAsync(
        this LearnOpsDbContext db, Guid userId, Guid[] roadmapIds, CancellationToken cancellationToken)
    {
        var weeks = await db.Weeks.AsNoTracking()
            .Where(w => w.UserId == userId && roadmapIds.Contains(w.RoadmapId))
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new { w.Id, w.RoadmapId, w.Position, w.Name })
            .ToListAsync(cancellationToken);
        if (weeks.Count == 0)
        {
            return new Dictionary<Guid, RoadmapOutline>();
        }

        var weekIds = weeks.Select(w => w.Id).ToArray();
        // Lọc theo danh sách tuần còn sống để loại luôn mục thuộc tuần đã nằm trong thùng rác (BR-19).
        var items = await db.Items.AsNoTracking()
            .Where(i => i.UserId == userId && weekIds.Contains(i.WeekId))
            .OrderBy(i => i.Position)
            .ThenBy(i => i.Id)
            .Select(i => new OutlineItem(i.Id, i.WeekId, i.Title, i.Status, i.RowVersion))
            .ToListAsync(cancellationToken);
        var homeworks = await db.GetWeekHomeworksAsync(userId, weekIds, cancellationToken);

        var itemsByWeek = items.ToLookup(i => i.WeekId);
        return weeks
            .GroupBy(w => w.RoadmapId)
            .ToDictionary(
                group => group.Key,
                group => new RoadmapOutline([.. group.Select(w => new OutlineWeek(
                    w.Id, w.Position, w.Name, homeworks.GetValueOrDefault(w.Id), [.. itemsByWeek[w.Id]]))]));
    }
}
