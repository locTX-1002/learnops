using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Xuất lộ trình, tuần, mục học và bài tập đang hoạt động của đúng chủ sở hữu (FR-15).</summary>
public sealed class RoadmapDataExportSource(LearnOpsDbContext db) : IUserDataExportSource
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var roadmaps = await db.Roadmaps.AsNoTracking()
            .Where(r => r.UserId == userId)
            .OrderBy(r => r.CreatedAt)
            .ThenBy(r => r.Id)
            .Select(r => new
            {
                r.Id,
                r.Title,
                r.TemplateId,
                r.PausedAt,
                r.StructureVersion,
                r.CreatedAt,
                r.UpdatedAt,
            })
            .ToListAsync(cancellationToken);

        var roadmapIds = roadmaps.Select(r => r.Id).ToArray();
        var weeks = roadmapIds.Length == 0
            ? []
            : await db.Weeks.AsNoTracking()
                .Where(w => w.UserId == userId && roadmapIds.Contains(w.RoadmapId))
                .OrderBy(w => w.Position)
                .ThenBy(w => w.Id)
                .Select(w => new { w.Id, w.RoadmapId, w.Position, w.Name, w.CreatedAt, w.UpdatedAt })
                .ToListAsync(cancellationToken);

        var weekIds = weeks.Select(w => w.Id).ToArray();
        var items = weekIds.Length == 0
            ? []
            : await db.Items.AsNoTracking()
                .Where(i => i.UserId == userId && weekIds.Contains(i.WeekId))
                .OrderBy(i => i.Position)
                .ThenBy(i => i.Id)
                .Select(i => new
                {
                    i.Id,
                    i.WeekId,
                    i.Position,
                    i.Title,
                    i.DescriptionMd,
                    i.ResourceUrl,
                    i.PlayKey,
                    Status = RoadmapPolicy.FormatItemStatus(i.Status),
                    i.CompletedAt,
                    i.CreatedAt,
                    i.UpdatedAt,
                })
                .ToListAsync(cancellationToken);

        var itemIds = items.Where(i => i.PlayKey is not null).Select(i => i.Id).ToArray();
        var plays = itemIds.Length == 0
            ? []
            : await db.ItemPlays.AsNoTracking()
                .Where(p => p.UserId == userId && itemIds.Contains(p.ItemId))
                .OrderBy(p => p.FinishedAt)
                .ThenBy(p => p.Id)
                .ToListAsync(cancellationToken);

        var homeworks = weekIds.Length == 0
            ? []
            : await db.Homeworks.AsNoTracking()
                .Where(h => h.UserId == userId && weekIds.Contains(h.WeekId))
                .OrderBy(h => h.CreatedAt)
                .ThenBy(h => h.Id)
                .Select(h => new
                {
                    h.Id,
                    h.WeekId,
                    h.BriefMd,
                    h.HintStartMd,
                    h.HintPitfallMd,
                    h.SampleMd,
                    h.SubmissionUrl,
                    h.SubmittedAt,
                    h.CreatedAt,
                    h.UpdatedAt,
                })
                .ToListAsync(cancellationToken);

        var hwIds = homeworks.Select(h => h.Id).ToArray();
        var criteria = hwIds.Length == 0
            ? []
            : await db.HomeworkCriteria.AsNoTracking()
                .Where(c => hwIds.Contains(c.HomeworkId))
                .OrderBy(c => c.Position)
                .ThenBy(c => c.Id)
                .Select(c => new { c.Id, c.HomeworkId, c.Position, c.Title, c.IsMet, c.ItemId })
                .ToListAsync(cancellationToken);

        var itemsByWeek = items.ToLookup(i => i.WeekId);
        var playsByItem = plays.ToLookup(p => p.ItemId, PlayPolicy.ToResponse);
        var criteriaByHw = criteria.ToLookup(c => c.HomeworkId);
        var hwByWeek = homeworks.ToLookup(h => h.WeekId);
        var weeksByRoadmap = weeks.ToLookup(w => w.RoadmapId);

        var payload = roadmaps.Select(r => new
        {
            r.Id,
            r.Title,
            r.TemplateId,
            r.PausedAt,
            r.StructureVersion,
            r.CreatedAt,
            r.UpdatedAt,
            Weeks = weeksByRoadmap[r.Id].Select(w => new
            {
                w.Id,
                w.Position,
                w.Name,
                w.CreatedAt,
                w.UpdatedAt,
                Items = itemsByWeek[w.Id].Select(i => new
                {
                    i.Id,
                    i.WeekId,
                    i.Position,
                    i.Title,
                    i.DescriptionMd,
                    i.ResourceUrl,
                    i.PlayKey,
                    i.Status,
                    i.CompletedAt,
                    i.CreatedAt,
                    i.UpdatedAt,
                    Plays = playsByItem[i.Id],
                }),
                Homework = hwByWeek[w.Id].Select(h => new
                {
                    h.Id,
                    h.BriefMd,
                    h.HintStartMd,
                    h.HintPitfallMd,
                    h.SampleMd,
                    h.SubmissionUrl,
                    h.SubmittedAt,
                    Criteria = criteriaByHw[h.Id],
                }).FirstOrDefault(),
            }),
        });

        return [new ExportArchiveEntry("roadmaps.json", JsonSerializer.Serialize(payload, JsonOptions))];
    }
}
