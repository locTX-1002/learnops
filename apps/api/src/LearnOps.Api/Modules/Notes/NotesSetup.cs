using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Notes;

public static class NotesSetup
{
    public static void AddNotesModule(this IServiceCollection services)
    {
        services.AddScoped<INoteItemCounter, NoteItemCounter>();
        services.AddScoped<INoteItemUnlinker, NoteItemUnlinker>();
        services.AddScoped<ITrashSource, NoteTrashSource>();
        services.AddScoped<IUserDataExportSource, NoteDataExportSource>();
        services.AddScoped<IItemNotesReader, ItemNotesReader>();
        services.AddScoped<INoteContentReader, NoteContentReader>();
        services.AddScoped<NoteService>();
    }
}
