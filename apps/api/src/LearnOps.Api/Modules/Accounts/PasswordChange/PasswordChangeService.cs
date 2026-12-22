using System.Net;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.PasswordChange;

/// <summary>
/// Đổi mật khẩu khi đang đăng nhập theo đúng thứ tự spec:
/// cửa sổ 10 phút -> độ dài mật khẩu -> khóa email + IP -> mật khẩu hiện tại -> HIBP
/// -> vô hiệu link đặt lại, đổi mật khẩu, thu hồi phiên khác và hủy email đặt lại chờ gửi trong một transaction.
/// </summary>
public sealed class PasswordChangeService(
    LearnOpsDbContext db,
    LoginLockoutService lockouts,
    IEmailOutbox emailOutbox,
    IPwnedPasswordChecker pwnedPasswordChecker,
    IPasswordHasher<User> passwordHasher,
    DummyPasswordHash dummyPasswordHash,
    TimeProvider time,
    ILogger<PasswordChangeService> logger)
{
    public async Task<PasswordChangeResult> ChangeAsync(
        Guid userId,
        Guid sessionId,
        string? currentPassword,
        string? newPassword,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;
        var now = time.GetUtcNow();

        // Đọc auth_time từ DB trước mọi kiểm tra khác để xác thực lại có hiệu lực ngay mà không cần cấp JWT mới.
        if (!await ReauthPolicy.IsRecentAsync(db, sessionId, now, cancellationToken))
        {
            return PasswordChangeResult.ReauthRequired();
        }

        var currentPasswordRequired = string.IsNullOrEmpty(currentPassword);
        var currentPasswordTooLong = !currentPasswordRequired && currentPassword!.Length > SignupPolicy.MaxPasswordLength;
        var newPasswordInvalidLength = newPassword is null
            || newPassword.Length < SignupPolicy.MinPasswordLength
            || newPassword.Length > SignupPolicy.MaxPasswordLength;

        if (currentPasswordRequired || currentPasswordTooLong || newPasswordInvalidLength)
        {
            return PasswordChangeResult.ValidationFailed(
                new PasswordChangeValidation(currentPasswordRequired, currentPasswordTooLong, newPasswordInvalidLength));
        }

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .FirstOrDefaultAsync(cancellationToken);

        if (user is null)
        {
            return PasswordChangeResult.Unauthenticated();
        }

        var lockout = await lockouts.GetStateAsync(user.Email, normalizedIp, cancellationToken);
        if (lockout.IsLocked)
        {
            logger.LogWarning("Từ chối đổi mật khẩu vì cặp email + IP đang tạm khóa (chờ {RetryAfterSeconds} giây)", lockout.RetryAfterSeconds!.Value);
            return PasswordChangeResult.Locked(lockout.RetryAfterSeconds!.Value);
        }

        if (user.PasswordHash is null)
        {
            // Băm giả để thời gian phản hồi không lộ việc tài khoản chưa có mật khẩu (đợt 2).
            _ = passwordHasher.VerifyHashedPassword(DummyPasswordHash.PlaceholderUser, dummyPasswordHash.Value, currentPassword!);
            await RecordFailureAsync(user.Email, normalizedIp, cancellationToken);
            return PasswordChangeResult.CurrentPasswordIncorrect();
        }

        var verification = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, currentPassword!);
        if (verification == PasswordVerificationResult.Failed)
        {
            await RecordFailureAsync(user.Email, normalizedIp, cancellationToken);
            return PasswordChangeResult.CurrentPasswordIncorrect();
        }

        // Kiểm HIBP sau khi mật khẩu hiện tại đúng để không gọi dịch vụ ngoài cho request sai mật khẩu.
        var pwned = await pwnedPasswordChecker.CheckAsync(newPassword!, cancellationToken);
        if (pwned == PwnedPasswordResult.Pwned)
        {
            return PasswordChangeResult.PasswordPwned();
        }

        // Băm trước khi mở transaction để không giữ khóa dòng DB trong lúc chạy PBKDF2.
        var newPasswordHash = passwordHasher.HashPassword(user, newPassword!);
        var newSecurityStamp = SignupCrypto.GenerateSecurityStamp();

        var txNow = time.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Vô hiệu link đặt lại còn hạn trước UPDATE users để giữ cùng thứ tự khóa
        // one_time_tokens -> users với PasswordResetService.CompleteAsync, tránh deadlock khi chạy song song.
        await db.OneTimeTokens
            .Where(t => t.UserId == userId
                && t.Purpose == OneTimeTokenPurpose.ResetPassword
                && t.UsedAt == null
                && t.ExpiresAt > txNow)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, txNow), cancellationToken);

        // Điều kiện hash cũ chưa đổi (CAS) ngăn ghi đè mật khẩu nếu request khác vừa đổi song song.
        var updated = await db.Users
            .Where(u => u.Id == userId && u.PasswordHash == user.PasswordHash)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.PasswordHash, newPasswordHash)
                .SetProperty(u => u.SecurityStamp, newSecurityStamp)
                .SetProperty(u => u.UpdatedAt, txNow), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return PasswordChangeResult.CurrentPasswordIncorrect();
        }

        // Khóa và kiểm lại phiên hiện tại trong transaction sau khi UPDATE users để giữ thứ tự khóa
        // one_time_tokens -> users -> sessions -> refresh_tokens -> login_lockouts -> email_outbox
        // và chặn đổi mật khẩu nếu phiên vừa bị thu hồi.
        var lockedSession = await db.Database
            .SqlQuery<DateTimeOffset?>(
                $"SELECT revoked_at AS \"Value\" FROM sessions WHERE id = {sessionId} AND user_id = {userId} FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedSession.Count == 0 || lockedSession[0] is not null)
        {
            await tx.RollbackAsync(cancellationToken);
            return PasswordChangeResult.Unauthenticated();
        }

        // Giữ thứ tự khóa sessions -> refresh_tokens giống SessionService để tránh deadlock.
        await db.Sessions
            .Where(s => s.UserId == userId && s.Id != sessionId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, txNow)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.PasswordChanged), cancellationToken);

        await db.RefreshTokens
            .Where(t => t.UsedAt == null
                && db.Sessions.Any(s => s.Id == t.SessionId && s.UserId == userId && s.Id != sessionId))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, txNow), cancellationToken);

        await lockouts.ResetAsync(user.Email, normalizedIp, cancellationToken);

        // Hủy email đặt lại còn chờ gửi để không phát hành link mới sau khi mật khẩu đã đổi.
        await emailOutbox.CancelPendingAsync(userId, EmailKind.ResetPassword, cancellationToken);

        await tx.CommitAsync(cancellationToken);
        return PasswordChangeResult.Ok();
    }

    private async Task RecordFailureAsync(string email, IPAddress ip, CancellationToken cancellationToken)
    {
        var failures = await lockouts.RecordFailureAsync(email, ip, cancellationToken);
        if (failures >= LoginLockoutService.MaxFailedAttempts)
        {
            logger.LogWarning("Tạm khóa cặp email + IP sau {Failures} lần sai mật khẩu khi đổi mật khẩu", failures);
        }
    }
}
