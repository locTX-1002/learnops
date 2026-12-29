using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đọc các câu làm sai (misses &gt; 0) trong item_plays của mục học còn sống (FR-20, BR-64).</summary>
public sealed class PlayMistakeReviewSource(LearnOpsDbContext db) : IReviewCardSource
{
    private const int MaxSourceKeyLength = 80;
    private const int MaxAnswerSnippetLength = 400;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public string SourceType => "play_mistake";

    public async Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default)
    {
        if (noteId is not null)
        {
            return new ReviewSourceBatch([]);
        }

        var rows = await (
            from p in db.ItemPlays.AsNoTracking()
            join i in db.Items.AsNoTracking() on new { p.ItemId, p.UserId } equals new { ItemId = i.Id, i.UserId }
            join w in db.Weeks.AsNoTracking() on i.WeekId equals w.Id
            join r in db.Roadmaps.AsNoTracking() on i.RoadmapId equals r.Id
            where p.UserId == userId
            orderby p.FinishedAt, p.Id
            select new
            {
                p.ItemId,
                p.PlayKey,
                p.Results,
                p.FinishedAt,
                i.Title,
                i.DescriptionMd,
            })
            .ToListAsync(cancellationToken);

        var deduped = new Dictionary<(Guid ItemId, string SourceKey), MistakeEntry>();
        foreach (var row in rows)
        {
            List<PlayResult>? results;
            try
            {
                results = JsonSerializer.Deserialize<List<PlayResult>>(row.Results, JsonOptions);
            }
            catch (JsonException)
            {
                continue;
            }

            if (results is null)
            {
                continue;
            }

            foreach (var result in results)
            {
                if (result.Misses <= 0 || string.IsNullOrWhiteSpace(result.Key))
                {
                    continue;
                }

                var sourceKey = $"{row.PlayKey}:{result.Key}";
                if (sourceKey.Length > MaxSourceKeyLength || sourceKey.Any(char.IsWhiteSpace))
                {
                    continue;
                }

                var mapKey = (row.ItemId, sourceKey);
                if (!deduped.TryGetValue(mapKey, out var existing))
                {
                    deduped[mapKey] = new MistakeEntry(
                        row.ItemId,
                        sourceKey,
                        row.PlayKey,
                        result.Key,
                        row.Title,
                        row.DescriptionMd,
                        result.Misses,
                        row.FinishedAt);
                }
                else
                {
                    deduped[mapKey] = existing with
                    {
                        TotalMisses = existing.TotalMisses + result.Misses,
                    };
                }
            }
        }

        var candidates = deduped.Values
            .OrderBy(m => m.FirstSeenAt)
            .ThenBy(m => m.ItemId)
            .ThenBy(m => m.SourceKey, StringComparer.Ordinal)
            .Select(m =>
            {
                var description = m.DescriptionMd?.Trim();
                var answer = !string.IsNullOrEmpty(description)
                    ? SafeText.TruncateSafe(description, MaxAnswerSnippetLength)
                    : $"Xem lại phần \"{m.QuestionKey}\" trong màn \"{m.PlayKey}\" của bài \"{m.ItemTitle}\".";

                return new ReviewSourceCandidate(
                    SourceType,
                    m.ItemId,
                    m.SourceKey,
                    m.ItemTitle,
                    $"Ôn lại câu \"{m.QuestionKey}\" trong màn \"{m.PlayKey}\" của bài \"{m.ItemTitle}\" (đã sai {m.TotalMisses} lần).",
                    answer,
                    m.ItemTitle,
                    m.FirstSeenAt);
            })
            .ToList();

        return new ReviewSourceBatch(candidates);
    }

    private sealed record MistakeEntry(
        Guid ItemId,
        string SourceKey,
        string PlayKey,
        string QuestionKey,
        string ItemTitle,
        string? DescriptionMd,
        int TotalMisses,
        DateTimeOffset FirstSeenAt);
}
