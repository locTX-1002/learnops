using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Đọc các câu thử nhanh từ mục "Thử nhanh" / "Quick check" của bài đã xong
/// thuộc lộ trình tạo từ khóa mẫu (FR-20, BR-64).
/// </summary>
public sealed class LessonCheckReviewSource(LearnOpsDbContext db) : IReviewCardSource
{
    public string SourceType => "lesson_check";

    public async Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default)
    {
        if (noteId is not null)
        {
            return new ReviewSourceBatch([]);
        }

        // Items, Weeks và Roadmaps đều có query filter deleted_at IS NULL.
        var rows = await (
            from i in db.Items.AsNoTracking()
            join w in db.Weeks.AsNoTracking() on i.WeekId equals w.Id
            join r in db.Roadmaps.AsNoTracking() on i.RoadmapId equals r.Id
            where i.UserId == userId
                && r.UserId == userId
                && i.Status == ItemStatus.Done
                && r.TemplateId != null
                && i.DescriptionMd != null
            orderby i.CompletedAt ?? i.CreatedAt, i.Id
            select new
            {
                i.Id,
                i.Title,
                i.DescriptionMd,
                i.RoadmapId,
                CreatedAt = i.CompletedAt ?? i.CreatedAt,
            })
            .ToListAsync(cancellationToken);

        var candidates = new List<ReviewSourceCandidate>();
        foreach (var row in rows)
        {
            var checks = LessonCheckParser.Parse(row.DescriptionMd);
            foreach (var check in checks)
            {
                candidates.Add(new ReviewSourceCandidate(
                    SourceType,
                    row.Id,
                    check.Key,
                    row.Title,
                    check.Prompt,
                    check.Answer,
                    row.Title,
                    row.CreatedAt,
                    row.RoadmapId));
            }
        }

        return new ReviewSourceBatch(candidates);
    }
}
