using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

public sealed class NoteContentReader(LearnOpsDbContext db) : INoteContentReader
{
    public async Task<NoteContentSnapshot?> GetActiveNoteAsync(
        Guid userId, Guid noteId, CancellationToken cancellationToken = default)
    {
        return await db.Notes.AsNoTracking()
            .Where(n => n.Id == noteId && n.UserId == userId)
            .Select(n => new NoteContentSnapshot(n.Id, n.Title, n.ContentMd, n.RowVersion))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> GetActiveNoteIdsAsync(Guid userId, CancellationToken cancellationToken = default) =>
        await db.Notes.AsNoTracking().Where(n => n.UserId == userId).Select(n => n.Id).ToListAsync(cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, string>> GetActiveNoteTitlesAsync(
        Guid userId, Guid? noteId = null, CancellationToken cancellationToken = default)
    {
        var query = db.Notes.AsNoTracking().Where(n => n.UserId == userId);
        if (noteId is not null)
        {
            query = query.Where(n => n.Id == noteId.Value);
        }

        var rows = await query
            .Select(n => new { n.Id, n.Title, n.ContentMd })
            .ToListAsync(cancellationToken);

        return rows.ToDictionary(
            r => r.Id,
            r =>
            {
                var trimmed = r.ContentMd.TrimStart();
                return NotePolicy.BuildDisplayTitle(
                    r.Title,
                    trimmed.Length > NotePolicy.ContentPreviewChars
                        ? trimmed[..NotePolicy.ContentPreviewChars]
                        : trimmed);
            });
    }
}
