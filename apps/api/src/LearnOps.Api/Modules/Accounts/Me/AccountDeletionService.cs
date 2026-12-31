using System.Net;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Me;

public enum AccountDeletionOutcome
{
    Scheduled,
    ReauthRequired,
    EmailMismatch,
    NotFound,
}

public sealed record AccountDeletionResult(AccountDeletionOutcome Outcome, DateTimeOffset? DeletionDueAt = null);

/// <summary>Yêu cầu xóa tài khoản (chờ 7 ngày, thu hồi mọi phiên) và hủy yêu cầu xóa khi đăng nhập lại (FR-09).</summary>
public sealed class AccountDeletionService(
    LearnOpsDbContext db,
    IEmailOutbox emailOutbox,
    TimeProvider time)
{
    public static readonly TimeSpan GracePeriod = TimeSpan.FromDays(7);

    public async Task<AccountDeletionResult> RequestDeletionAsync(
        Guid userId,
        Guid sessionId,
        string? confirmationEmail,
        IPAddress? clientIp,
        CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        if (!await ReauthPolicy.IsRecentAsync(db, sessionId, now, cancellationToken))
        {
            return new AccountDeletionResult(AccountDeletionOutcome.ReauthRequired);
        }

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.Id, u.Email, u.UiLanguage })
            .FirstOrDefaultAsync(cancellationToken);

        if (user is null)
        {
            return new AccountDeletionResult(AccountDeletionOutcome.NotFound);
        }

        var normalizedInput = (confirmationEmail ?? "").Trim();
        if (!string.Equals(normalizedInput, user.Email, StringComparison.OrdinalIgnoreCase))
        {
            return new AccountDeletionResult(AccountDeletionOutcome.EmailMismatch);
        }

        var dueAt = now + GracePeriod;
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var updated = await db.Users
            .Where(u => u.Id == userId && u.Status == AccountStatus.Active)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.Status, AccountStatus.PendingDeletion)
                .SetProperty(u => u.DeletionDueAt, dueAt)
                .SetProperty(u => u.UpdatedAt, now), cancellationToken);

        if (updated == 0)
        {
            // Lệnh khác vừa đặt lịch xóa sau lần đọc ở trên, nên phải đọc lại hạn xóa.
            var scheduledAt = await db.Users.AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => u.DeletionDueAt)
                .FirstOrDefaultAsync(cancellationToken);
            return scheduledAt is null
                ? new AccountDeletionResult(AccountDeletionOutcome.NotFound)
                : new AccountDeletionResult(AccountDeletionOutcome.Scheduled, scheduledAt);
        }

        await db.Sessions
            .Where(s => s.UserId == userId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, now)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.AccountDeletion), cancellationToken);

        await db.RefreshTokens
            .Where(t => t.UsedAt == null && db.Sessions.Any(s => s.Id == t.SessionId && s.UserId == userId))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, now), cancellationToken);

        emailOutbox.Enqueue(new EmailRequest(
            EmailKind.DeletionScheduled,
            user.Email,
            user.UiLanguage,
            UserId: userId,
            RequestIp: clientIp,
            Payload: new DeletionScheduledPayload(dueAt)));
        await db.SaveChangesAsync(cancellationToken);

        await tx.CommitAsync(cancellationToken);
        return new AccountDeletionResult(AccountDeletionOutcome.Scheduled, dueAt);
    }

    public async Task<bool> CancelDeletionAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var updated = await db.Users
            .Where(u => u.Id == userId && u.Status == AccountStatus.PendingDeletion && u.DeletionDueAt > now)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.Status, AccountStatus.Active)
                .SetProperty(u => u.DeletionDueAt, (DateTimeOffset?)null)
                .SetProperty(u => u.UpdatedAt, now), cancellationToken);

        return updated > 0;
    }
}
