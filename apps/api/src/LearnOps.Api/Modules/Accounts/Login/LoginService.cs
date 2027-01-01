using System.Net;
using System.Security.Cryptography;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Login;

/// <summary>Hash giả tính một lần lúc khởi động cùng tham số hasher thật để chống lộ email qua thời gian phản hồi (STRIDE I2, TC-160).</summary>
public sealed class DummyPasswordHash
{
    public static readonly User PlaceholderUser = new()
    {
        Email = "dummy@learnops.invalid",
        EmailVerifiedAt = DateTimeOffset.UnixEpoch,
        DisplayName = "",
        SecurityStamp = "",
        CreatedAt = DateTimeOffset.UnixEpoch,
        UpdatedAt = DateTimeOffset.UnixEpoch,
    };

    public DummyPasswordHash(IPasswordHasher<User> hasher) =>
        Value = hasher.HashPassword(PlaceholderUser, Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));

    public string Value { get; }
}

/// <summary>Nghiệp vụ đăng nhập: khóa email + IP -> Turnstile (>= 3 lần sai) -> kiểm mật khẩu (kèm băm giả) -> tạo phiên.</summary>
public sealed class LoginService(
    LearnOpsDbContext db,
    LoginLockoutService lockouts,
    ITurnstileVerifier turnstile,
    IPasswordHasher<User> passwordHasher,
    DummyPasswordHash dummyPasswordHash,
    TimeProvider time,
    SessionService sessions)
{
    public async Task<LoginResult> LoginAsync(
        string normalizedEmail,
        string password,
        string? turnstileToken,
        string? userAgent,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var lockout = await lockouts.GetStateAsync(normalizedEmail, clientIp, cancellationToken);
        if (lockout.IsLocked)
        {
            return LoginResult.Locked(lockout.RetryAfterSeconds!.Value);
        }

        if (lockout.RequiresTurnstile)
        {
            var verify = await turnstile.VerifyAsync(turnstileToken, clientIp, cancellationToken);
            if (verify == TurnstileResult.Failed)
            {
                return LoginResult.RequireTurnstile();
            }
        }

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Email == normalizedEmail)
            .FirstOrDefaultAsync(cancellationToken);

        if (user?.PasswordHash is null
            || (user.Status == AccountStatus.PendingDeletion && (user.DeletionDueAt is null || user.DeletionDueAt <= time.GetUtcNow())))
        {
            // Luôn băm giả để thời gian phản hồi tương đương kiểm mật khẩu thật; kết quả luôn coi là sai.
            _ = passwordHasher.VerifyHashedPassword(DummyPasswordHash.PlaceholderUser, dummyPasswordHash.Value, password);
            var failures = await lockouts.RecordFailureAsync(normalizedEmail, clientIp, cancellationToken);
            return LoginResult.InvalidCredentials(failures >= LoginLockoutService.TurnstileThreshold);
        }

        var passwordResult = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (passwordResult == PasswordVerificationResult.Failed)
        {
            var failures = await lockouts.RecordFailureAsync(normalizedEmail, clientIp, cancellationToken);
            return LoginResult.InvalidCredentials(failures >= LoginLockoutService.TurnstileThreshold);
        }

        var verifiedHash = user.PasswordHash;
        if (passwordResult == PasswordVerificationResult.SuccessRehashNeeded)
        {
            var newHash = passwordHasher.HashPassword(user, password);
            // Chỉ ghi đè khi hash trong DB chưa đổi so với lúc đọc (CAS), tránh ghi đè mật khẩu mới đổi/đặt lại song song.
            var rehashed = await db.Users
                .Where(u => u.Id == user.Id && u.PasswordHash == user.PasswordHash)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.PasswordHash, newHash), cancellationToken);
            verifiedHash = rehashed == 1 ? newHash : verifiedHash;
        }

        // Tạo phiên và xóa bộ đếm khóa trong cùng transaction để lỗi khi tạo phiên không vô tình xóa mất khóa đăng nhập.
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Mật khẩu có thể vừa được đổi hoặc đặt lại sau lúc kiểm ở trên. Khóa dòng user rồi so lại, để mật khẩu cũ
        // không mở được phiên sau khi lệnh đổi đã thu hồi hết phiên. Thứ tự khóa users -> sessions giống PasswordResetService.
        var currentHash = await db.Database
            .SqlQuery<string?>($"SELECT password_hash AS \"Value\" FROM users WHERE id = {user.Id} FOR SHARE")
            .ToListAsync(cancellationToken);
        if (currentHash.Count == 0 || currentHash[0] != verifiedHash)
        {
            await tx.RollbackAsync(cancellationToken);
            return LoginResult.InvalidCredentials(lockout.RequiresTurnstile);
        }

        var tokens = await sessions.CreateAsync(user.Id, userAgent, clientIp, cancellationToken);
        await lockouts.ResetAsync(normalizedEmail, clientIp, cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return LoginResult.Ok(new LoginResponse(
            tokens.SessionId,
            tokens.AccessToken,
            tokens.AccessTokenExpiresAt,
            tokens.RefreshToken,
            tokens.RefreshTokenExpiresAt,
            new LoginUserResponse(
                user.Id,
                user.Email,
                user.DisplayName,
                UserPreferences.FormatLanguage(user.UiLanguage),
                UserPreferences.FormatTheme(user.UiTheme))));
    }
}
