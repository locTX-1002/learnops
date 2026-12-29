using LearnOps.Api.Common.Errors;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Ai;

/// <summary>Đọc câu hỏi từ các bộ AI đã sinh xong thuộc ghi chú còn sống (FR-20, BR-64).</summary>
public sealed class AiQuestionReviewSource(
    LearnOpsDbContext db,
    INoteContentReader notes,
    IStringLocalizer<ErrorTexts> texts) : IReviewCardSource
{
    public string SourceType => "ai_question";

    public async Task<ReviewSourceBatch> LoadCandidatesAsync(
        Guid userId,
        Guid? noteId = null,
        CancellationToken cancellationToken = default)
    {
        var noteTitles = await notes.GetActiveNoteTitlesAsync(userId, noteId, cancellationToken);
        if (noteTitles.Count == 0)
        {
            return new ReviewSourceBatch([]);
        }

        var citationLabel = texts["review.ai_citation_label"].Value;
        var defaultTitle = texts["review.ai_default_title"].Value;

        var noteIds = noteTitles.Keys.ToArray();
        var rows = await (
            from q in db.AiQuestions.AsNoTracking()
            join s in db.AiQuestionSets.AsNoTracking() on q.QuestionSetId equals s.Id
            where s.UserId == userId && s.Status == "done" && noteIds.Contains(s.NoteId)
            orderby s.CreatedAt, s.Id, q.Position, q.Id
            select new
            {
                q.Id,
                s.NoteId,
                q.Question,
                q.Answer,
                q.Citation,
                CreatedAt = s.CompletedAt ?? s.CreatedAt,
            })
            .ToListAsync(cancellationToken);

        var candidates = new List<ReviewSourceCandidate>(rows.Count);
        foreach (var row in rows)
        {
            var prompt = row.Question.Trim();
            var answer = row.Answer.Trim();
            if (string.IsNullOrEmpty(prompt) || string.IsNullOrEmpty(answer))
            {
                continue;
            }

            var citation = row.Citation.Trim();
            var fullAnswer = string.IsNullOrEmpty(citation) ? answer : $"{answer}\n\n{citationLabel} {citation}";
            var title = noteTitles.GetValueOrDefault(row.NoteId) ?? defaultTitle;

            candidates.Add(new ReviewSourceCandidate(
                SourceType,
                row.Id,
                "",
                title,
                prompt,
                fullAnswer,
                title,
                row.CreatedAt));
        }

        return new ReviewSourceBatch(candidates);
    }
}
