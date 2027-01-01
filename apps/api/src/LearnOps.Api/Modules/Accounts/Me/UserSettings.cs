using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Me;

public sealed class UserSettings(LearnOpsDbContext db) : IUserAiSettings, IUserLanguageReader
{
    public Task<UserAiSettings?> GetAsync(Guid userId, CancellationToken cancellationToken = default) =>
        db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new UserAiSettings(u.AiConsentAt, u.AiEnabled))
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<bool> UpdateAsync(
        Guid userId, bool acceptConsent, bool? enabled, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var updated = await db.Users
            .Where(u => u.Id == userId)
            .ExecuteUpdateAsync(s =>
            {
                if (acceptConsent)
                {
                    s.SetProperty(u => u.AiConsentAt, now);
                }

                if (enabled is { } value)
                {
                    s.SetProperty(u => u.AiEnabled, value);
                }

                s.SetProperty(u => u.UpdatedAt, now);
            }, cancellationToken);
        return updated > 0;
    }

    public Task<UiLanguage?> GetUiLanguageAsync(Guid userId, CancellationToken cancellationToken = default) =>
        db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => (UiLanguage?)u.UiLanguage)
            .FirstOrDefaultAsync(cancellationToken);
}
