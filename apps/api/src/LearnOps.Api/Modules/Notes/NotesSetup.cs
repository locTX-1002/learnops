using LearnOps.Api.Modules.Notes.Contracts;

namespace LearnOps.Api.Modules.Notes;

public static class NotesSetup
{
    public static void AddNotesModule(this IServiceCollection services) =>
        services.AddScoped<INoteItemCounter, NoteItemCounter>();
}
