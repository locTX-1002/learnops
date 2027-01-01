using System.Globalization;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đọc các câu làm sai (misses &gt; 0) trong item_plays của mục học còn sống (FR-20, BR-64).</summary>
public sealed class PlayMistakeReviewSource(LearnOpsDbContext db, PlayReviewCardCatalog catalog) : IReviewCardSource
{
    private const int MaxSourceKeyLength = 80;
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

        var culture = CultureInfo.CurrentUICulture;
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
                i.RoadmapId,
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

                // Mã câu lạ chưa có chữ trong bảng của API thì bỏ qua, không tạo thẻ ôn từ mã thô.
                if (!catalog.TryGet(sourceKey, culture, out var cardText))
                {
                    continue;
                }

                var mapKey = (row.ItemId, sourceKey);
                if (!deduped.ContainsKey(mapKey))
                {
                    deduped[mapKey] = new MistakeEntry(
                        row.ItemId,
                        sourceKey,
                        row.Title,
                        cardText,
                        row.FinishedAt,
                        row.RoadmapId);
                }
            }
        }

        var candidates = deduped.Values
            .OrderBy(m => m.FirstSeenAt)
            .ThenBy(m => m.ItemId)
            .ThenBy(m => m.SourceKey, StringComparer.Ordinal)
            .Select(m => new ReviewSourceCandidate(
                SourceType,
                m.ItemId,
                m.SourceKey,
                m.ItemTitle,
                m.Text.Prompt,
                m.Text.Answer,
                m.ItemTitle,
                m.FirstSeenAt,
                m.RoadmapId))
            .ToList();

        return new ReviewSourceBatch(candidates);
    }

    private sealed record MistakeEntry(
        Guid ItemId,
        string SourceKey,
        string ItemTitle,
        PlayReviewCardText Text,
        DateTimeOffset FirstSeenAt,
        Guid RoadmapId);
}
