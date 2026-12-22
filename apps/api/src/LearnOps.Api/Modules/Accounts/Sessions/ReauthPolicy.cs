using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Kiểm cửa sổ xác thực lại 10 phút từ DB để xác thực lại có hiệu lực ngay (FR-12).</summary>
public static class ReauthPolicy
{
    public static readonly TimeSpan MaxAge = TimeSpan.FromMinutes(10);

    public static async Task<bool> IsRecentAsync(
        LearnOpsDbContext db, Guid sessionId, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var authTime = await db.Sessions.AsNoTracking()
            .Where(s => s.Id == sessionId && s.RevokedAt == null)
            .Select(s => (DateTimeOffset?)s.AuthTime)
            .FirstOrDefaultAsync(cancellationToken);

        return authTime is { } value && now - value <= MaxAge;
    }
}
