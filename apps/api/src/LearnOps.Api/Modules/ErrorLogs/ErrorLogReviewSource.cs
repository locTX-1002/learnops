using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Review.Contracts;
using LearnOps.Api.Modules.Roadmaps.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Đọc các bản ghi lỗi còn sống làm nguồn thẻ ôn (FR-20, BR-64). Loại bản ghi thiếu cả nguyên nhân lẫn cách sửa.</summary>
public sealed class ErrorLogReviewSource(LearnOpsDbContext db, IItemReferenceLookup itemLookup) : IReviewCardSource
{
    private const int MaxTitleLength = 80;

    public string SourceType => "error_log";

    public async Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default)
    {
        if (noteId is not null)
        {
            return new ReviewSourceBatch([]);
        }

        var rows = await db.ErrorLogs.AsNoTracking()
            .Where(e => e.UserId == userId)
            .OrderBy(e => e.CreatedAt)
            .ThenBy(e => e.Id)
            .Select(e => new { e.Id, e.ItemId, e.Symptom, e.RootCauseMd, e.FixMd, e.CreatedAt })
            .ToListAsync(cancellationToken);

        var itemIds = rows.Where(r => r.ItemId.HasValue).Select(r => r.ItemId!.Value).Distinct().ToArray();
        var itemTitles = await itemLookup.GetTitlesAsync(userId, itemIds, cancellationToken);

        var candidates = new List<ReviewSourceCandidate>();
        var incompleteCount = 0;

        foreach (var row in rows)
        {
            var symptom = row.Symptom.Trim();
            var rootCause = row.RootCauseMd?.Trim();
            var fix = row.FixMd?.Trim();
            var hasRootCause = !string.IsNullOrEmpty(rootCause);
            var hasFix = !string.IsNullOrEmpty(fix);

            if (!hasRootCause && !hasFix)
            {
                incompleteCount++;
                continue;
            }

            if (string.IsNullOrEmpty(symptom))
            {
                continue;
            }

            var answer = (hasRootCause, hasFix) switch
            {
                (true, true) => $"Nguyên nhân: {rootCause}\n\nCách sửa: {fix}",
                (true, false) => $"Nguyên nhân: {rootCause}",
                _ => $"Cách sửa: {fix}",
            };

            string? contextTitle = null;
            if (row.ItemId is { } itemId && itemTitles.TryGetValue(itemId, out var title))
            {
                contextTitle = title;
            }

            candidates.Add(new ReviewSourceCandidate(
                SourceType,
                row.Id,
                "",
                SafeText.TruncateSafe(symptom, MaxTitleLength),
                symptom,
                answer,
                contextTitle,
                row.CreatedAt));
        }

        return new ReviewSourceBatch(candidates, incompleteCount);
    }
}
