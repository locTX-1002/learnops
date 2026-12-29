using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Ai;

/// <summary>Xuất các bộ câu hỏi ôn tập của ghi chú ngoài thùng rác (FR-15).</summary>
public sealed class AiQuestionDataExportSource(LearnOpsDbContext db, INoteContentReader notes) : IUserDataExportSource
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var noteIds = await notes.GetActiveNoteIdsAsync(userId, cancellationToken);
        var sets = await db.AiQuestionSets.AsNoTracking()
            .Where(s => s.UserId == userId && s.Status == "done" && noteIds.Contains(s.NoteId))
            .OrderByDescending(s => s.CreatedAt)
            .ThenByDescending(s => s.Id)
            .Select(s => new { s.Id, s.NoteId, s.Model, s.Language, s.CreatedAt })
            .ToListAsync(cancellationToken);
        var setIds = sets.Select(s => s.Id).ToArray();
        var questions = (await db.AiQuestions.AsNoTracking()
            .Where(q => setIds.Contains(q.QuestionSetId))
            .OrderBy(q => q.Position)
            .ToListAsync(cancellationToken)).ToLookup(q => q.QuestionSetId);

        var data = sets.Select(s => new
        {
            s.Id,
            s.NoteId,
            s.Model,
            s.Language,
            s.CreatedAt,
            Questions = questions[s.Id].Select(q => new { q.Question, q.Answer, q.Citation }),
        });
        return [new ExportArchiveEntry("ai-questions.json", JsonSerializer.Serialize(data, JsonOptions))];
    }
}
