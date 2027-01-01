using LearnOps.Api.Data;
using LearnOps.Api.Modules.Ai.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Ai;

public sealed class AiNoteQuestionReader(LearnOpsDbContext db) : IAiNoteQuestionReader
{
    public async Task<IReadOnlyList<Guid>> GetQuestionIdsAsync(
        Guid userId, Guid noteId, CancellationToken cancellationToken = default) =>
        await (
            from question in db.AiQuestions.AsNoTracking()
            join set in db.AiQuestionSets.AsNoTracking() on question.QuestionSetId equals set.Id
            where set.UserId == userId && set.NoteId == noteId
            select question.Id)
            .ToListAsync(cancellationToken);
}
