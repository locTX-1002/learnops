using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

public sealed record NotebookLesson(
    Guid ItemId,
    string Title,
    int WeekPosition,
    DateTimeOffset? CompletedAt,
    string Intro,
    IReadOnlyList<LessonPitfall> Pitfalls,
    IReadOnlyList<ItemNoteSummary> Notes);

public sealed record NotebookResponse(
    IReadOnlyList<NotebookLesson> Lessons,
    IReadOnlyList<ReviewMistake> Mistakes);

/// <summary>Sổ tay app tự ghi cho một khóa: ý chính của bài đã xong và các câu từng làm sai (FR-04, FR-05).</summary>
public sealed class RoadmapNotebookService(
    LearnOpsDbContext db,
    IItemNotesReader notes,
    IReviewMistakeReader mistakes)
{
    public async Task<NotebookResponse?> GetAsync(
        Guid userId, Guid roadmapId, CancellationToken cancellationToken = default)
    {
        if (!await db.Roadmaps.AsNoTracking().AnyAsync(r => r.Id == roadmapId && r.UserId == userId, cancellationToken))
        {
            return null;
        }

        var items = await (
            from i in db.Items.AsNoTracking()
            join w in db.Weeks.AsNoTracking() on i.WeekId equals w.Id
            where i.UserId == userId && i.RoadmapId == roadmapId && i.Status == ItemStatus.Done
            orderby i.CompletedAt descending, w.Position descending, i.Position descending
            select new { i.Id, i.Title, WeekPosition = w.Position, i.CompletedAt, i.DescriptionMd })
            .ToListAsync(cancellationToken);

        var notesByItem = await notes.ListByItemsAsync(userId, items.Select(i => i.Id).ToArray(), cancellationToken);
        var lessons = items
            .Select(i =>
            {
                var recap = LessonRecapParser.Parse(i.DescriptionMd);
                return new NotebookLesson(
                    i.Id, i.Title, i.WeekPosition, i.CompletedAt, recap.Intro, recap.Pitfalls, [.. notesByItem[i.Id]]);
            })
            .ToList();

        return new NotebookResponse(lessons, await mistakes.ListByRoadmapAsync(userId, roadmapId, cancellationToken));
    }
}
