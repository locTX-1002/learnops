using System.Net;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.PasswordReset;

/// <summary>
/// Ba nghiệp vụ đặt lại mật khẩu: yêu cầu link (luôn 202), kiểm link (chỉ đọc),
/// và hoàn tất (đổi mật khẩu, thu hồi mọi phiên cũ, mở khóa đăng nhập, hủy email đặt lại chờ gửi, tự đăng nhập trong một transaction).
/// </summary>
public sealed class PasswordResetService(
    LearnOpsDbContext db,
    ITurnstileVerifier turnstile,
    IEmailQuota emailQuota,
    IEmailOutbox emailOutbox,
    IPwnedPasswordChecker pwnedPasswordChecker,
    IPasswordHasher<User> passwordHasher,
    SessionService sessions,
    TimeProvider time,
    ILogger<PasswordResetService> logger)
{
    public async Task<PasswordResetRequestResult> RequestResetAsync(
        string normalizedEmail,
        string? turnstileToken,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;
        var verify = await turnstile.VerifyAsync(turnstileToken, normalizedIp, cancellationToken);
        if (verify == TurnstileResult.Failed)
        {
            return PasswordResetRequestResult.TurnstileRequired();
        }

        var now = time.GetUtcNow();
        var quota = await emailQuota.GetStateAsync(now, cancellationToken);
        if (quota.IsBlocked(EmailKind.ResetPassword))
        {
            var retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((quota.RetryAt!.Value - now).TotalSeconds));
            logger.LogWarning("Hết hạn mức email đặt lại mật khẩu, từ chối yêu cầu (chờ {RetryAfterSeconds} giây)", retryAfterSeconds);
            return PasswordResetRequestResult.EmailQuotaExhausted(retryAfterSeconds);
        }

        var lockKey = SignupCrypto.AdvisoryLockKey(SignupService.OutboxLockScope, normalizedEmail);
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        // Dùng chung phạm vi khóa với đăng ký để đếm BR-24 không bị đua khi trộn hai loại yêu cầu.
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({lockKey})", cancellationToken);

        if (!await SignupService.IsWithinBr24Async(db, normalizedEmail, normalizedIp, now, cancellationToken))
        {
            await transaction.CommitAsync(cancellationToken);
            return PasswordResetRequestResult.Accepted();
        }

        // Vẫn gửi link cho tài khoản PendingDeletion để người dùng đăng nhập lại hủy yêu cầu xóa (FR-09).
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Email == normalizedEmail)
            .Select(u => new { u.Id, u.Email, u.UiLanguage })
            .FirstOrDefaultAsync(cancellationToken);

        if (user is not null)
        {
            emailOutbox.Enqueue(new EmailRequest(
                EmailKind.ResetPassword,
                user.Email,
                user.UiLanguage,
                UserId: user.Id,
                RequestIp: normalizedIp));
            await db.SaveChangesAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return PasswordResetRequestResult.Accepted();
    }

    public async Task<PasswordResetLinkCheckResult> CheckLinkAsync(string rawToken, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrEmpty(rawToken) || rawToken.Length > PasswordResetPolicy.MaxTokenInputLength)
        {
            return PasswordResetLinkCheckResult.LinkExpired();
        }

        var now = time.GetUtcNow();
        var tokenHash = SignupCrypto.HashToken(rawToken);
        var row = await (
            from token in db.OneTimeTokens.AsNoTracking()
            join user in db.Users.AsNoTracking() on token.UserId equals user.Id
            where token.TokenHash == tokenHash && token.Purpose == OneTimeTokenPurpose.ResetPassword
            select new { user.Email, token.ExpiresAt, token.UsedAt })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null || row.UsedAt is not null || row.ExpiresAt <= now)
        {
            return PasswordResetLinkCheckResult.LinkExpired();
        }

        return PasswordResetLinkCheckResult.Ok(new PasswordResetLinkCheckResponse(
            SignupCrypto.MaskEmail(row.Email),
            row.ExpiresAt));
    }

    public async Task<CompletePasswordResetResult> CompleteAsync(
        string rawToken,
        string password,
        string? userAgent,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;
        if (string.IsNullOrEmpty(rawToken) || rawToken.Length > PasswordResetPolicy.MaxTokenInputLength)
        {
            return CompletePasswordResetResult.LinkExpired();
        }

        var now = time.GetUtcNow();
        var tokenHash = SignupCrypto.HashToken(rawToken);
        var row = await (
            from token in db.OneTimeTokens.AsNoTracking()
            join user in db.Users.AsNoTracking() on token.UserId equals user.Id
            where token.TokenHash == tokenHash && token.Purpose == OneTimeTokenPurpose.ResetPassword
            select new
            {
                token.Id,
                token.UserId,
                token.ExpiresAt,
                token.UsedAt,
                user.Email,
                user.UiLanguage,
                user.UiTheme,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null || row.UsedAt is not null || row.ExpiresAt <= now)
        {
            return CompletePasswordResetResult.LinkExpired();
        }

        // Kiểm HIBP sau khi xác nhận token còn hạn để tránh gọi dịch vụ ngoài cho token rác.
        var pwned = await pwnedPasswordChecker.CheckAsync(password, cancellationToken);
        if (pwned == PwnedPasswordResult.Pwned)
        {
            return CompletePasswordResetResult.PasswordPwned();
        }

        // Băm mật khẩu trước khi mở transaction để không giữ khóa dòng DB trong lúc chạy PBKDF2.
        var placeholder = new User
        {
            Id = row.UserId,
            Email = row.Email,
            EmailVerifiedAt = now,
            SecurityStamp = "",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var newPasswordHash = passwordHasher.HashPassword(placeholder, password);
        var newSecurityStamp = SignupCrypto.GenerateSecurityStamp();

        var txNow = time.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        // Đánh dấu used_at có điều kiện để hai request song song dùng cùng link chỉ một bên thắng.
        var marked = await db.OneTimeTokens
            .Where(t => t.Id == row.Id
                && t.Purpose == OneTimeTokenPurpose.ResetPassword
                && t.UsedAt == null
                && t.ExpiresAt > txNow)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, txNow), cancellationToken);
        if (marked == 0)
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompletePasswordResetResult.LinkExpired();
        }

        var updatedUser = await db.Users
            .Where(u => u.Id == row.UserId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.PasswordHash, newPasswordHash)
                .SetProperty(u => u.SecurityStamp, newSecurityStamp)
                .SetProperty(u => u.UpdatedAt, txNow), cancellationToken);
        if (updatedUser == 0)
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompletePasswordResetResult.LinkExpired();
        }

        // Giữ thứ tự khóa sessions -> refresh_tokens giống SessionService để tránh deadlock khi đua refresh/logout.
        await db.Sessions
            .Where(s => s.UserId == row.UserId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, txNow)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.PasswordChanged), cancellationToken);

        await db.RefreshTokens
            .Where(t => t.UsedAt == null && db.Sessions.Any(s => s.Id == t.SessionId && s.UserId == row.UserId))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, txNow), cancellationToken);

        // Xóa mọi dòng khóa của email ở tất cả IP (spec: mở khóa đăng nhập của email).
        await db.LoginLockouts
            .Where(x => x.Email == row.Email)
            .ExecuteDeleteAsync(cancellationToken);

        await db.OneTimeTokens
            .Where(t => t.UserId == row.UserId
                && t.Id != row.Id
                && t.Purpose == OneTimeTokenPurpose.ResetPassword
                && t.UsedAt == null
                && t.ExpiresAt > txNow)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, txNow), cancellationToken);

        // Hủy email đặt lại còn chờ gửi để không phát hành link mới sau khi mật khẩu đã đổi.
        // Không đụng dòng sending (worker đang giữ; composer đã có HoldClaimAsync và vô hiệu token cũ):
        // vẫn còn khoảng hở nhỏ nếu worker đã nhận việc trước lúc commit này nhưng chưa sinh token.
        await emailOutbox.CancelPendingAsync(row.UserId, EmailKind.ResetPassword, cancellationToken);

        // Tạo phiên mới trong cùng transaction: lỗi ở đây thì mật khẩu không đổi, phiên cũ còn và link dùng lại được.
        var tokens = await sessions.CreateAsync(row.UserId, userAgent, normalizedIp, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return CompletePasswordResetResult.Ok(new LoginResponse(
            tokens.SessionId,
            tokens.AccessToken,
            tokens.AccessTokenExpiresAt,
            tokens.RefreshToken,
            tokens.RefreshTokenExpiresAt,
            new LoginUserResponse(
                row.UserId,
                row.Email,
                row.UiLanguage == UiLanguage.En ? "en" : "vi",
                row.UiTheme switch
                {
                    UiTheme.Light => "light",
                    UiTheme.Dark => "dark",
                    _ => "system",
                })));
    }
}
