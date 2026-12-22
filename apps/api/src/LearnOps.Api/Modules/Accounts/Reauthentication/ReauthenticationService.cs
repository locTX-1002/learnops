using System.Net;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Login;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Reauthentication;

/// <summary>Xác thực lại mật khẩu cho thao tác nhạy cảm: kiểm khóa -> kiểm mật khẩu (kèm băm giả) -> cập nhật auth_time và xóa bộ đếm (FR-12).</summary>
public sealed class ReauthenticationService(
    LearnOpsDbContext db,
    LoginLockoutService lockouts,
    IPasswordHasher<User> passwordHasher,
    DummyPasswordHash dummyPasswordHash,
    TimeProvider time,
    ILogger<ReauthenticationService> logger)
{
    public async Task<ReauthenticateResult> ReauthenticateAsync(
        Guid userId,
        Guid sessionId,
        string password,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .FirstOrDefaultAsync(cancellationToken);

        if (user is null)
        {
            return ReauthenticateResult.Unauthenticated();
        }

        var lockout = await lockouts.GetStateAsync(user.Email, normalizedIp, cancellationToken);
        if (lockout.IsLocked)
        {
            logger.LogWarning("Từ chối xác thực lại vì cặp email + IP đang tạm khóa (chờ {RetryAfterSeconds} giây)", lockout.RetryAfterSeconds!.Value);
            return ReauthenticateResult.Locked(lockout.RetryAfterSeconds!.Value);
        }

        if (user.PasswordHash is null)
        {
            // Băm giả để thời gian phản hồi không lộ việc tài khoản chưa có mật khẩu (đợt 2).
            _ = passwordHasher.VerifyHashedPassword(DummyPasswordHash.PlaceholderUser, dummyPasswordHash.Value, password);
            await RecordFailureAsync(user.Email, normalizedIp, cancellationToken);
            return ReauthenticateResult.InvalidCredentials();
        }

        var verification = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (verification == PasswordVerificationResult.Failed)
        {
            await RecordFailureAsync(user.Email, normalizedIp, cancellationToken);
            return ReauthenticateResult.InvalidCredentials();
        }

        var now = time.GetUtcNow();
        // Cập nhật auth_time và xóa bộ đếm trong cùng transaction để lỗi xóa không để lại auth_time mới.
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
        var updated = await db.Sessions
            .Where(s => s.Id == sessionId && s.UserId == userId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.AuthTime, now), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return ReauthenticateResult.Unauthenticated();
        }

        await lockouts.ResetAsync(user.Email, normalizedIp, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return ReauthenticateResult.Ok();
    }

    private async Task RecordFailureAsync(string email, IPAddress ip, CancellationToken cancellationToken)
    {
        var failures = await lockouts.RecordFailureAsync(email, ip, cancellationToken);
        if (failures >= LoginLockoutService.MaxFailedAttempts)
        {
            logger.LogWarning("Tạm khóa cặp email + IP sau {Failures} lần sai mật khẩu khi xác thực lại", failures);
        }
    }
}
