using System.Data;
using System.Net;
using System.Security.Cryptography;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>
/// Ba bước còn lại của đăng ký: kiểm link (không tiêu thụ), nhập mã 6 số đổi vé dùng một lần,
/// và hoàn tất (kiểm HIBP, khóa chỗ BR-37, tạo tài khoản đã xác minh, vô hiệu mã, tự đăng nhập).
/// </summary>
public sealed class SignupCompleteService(
    LearnOpsDbContext db,
    IOptions<SignupOptions> options,
    IPwnedPasswordChecker pwnedPasswordChecker,
    IPasswordHasher<User> passwordHasher,
    SessionService sessions,
    TimeProvider time)
{
    public const string SlotLockScope = "signup-slot";
    private const string SlotLockName = "global";

    private const string RecordCodeFailureSql = """
        UPDATE signup_requests
        SET
            code_attempts = code_attempts + 1,
            code_fails_24h = CASE
                WHEN code_fails_since IS NULL OR code_fails_since <= @failWindowStart THEN 1
                ELSE code_fails_24h + 1
            END,
            code_fails_since = CASE
                WHEN code_fails_since IS NULL OR code_fails_since <= @failWindowStart THEN @now
                ELSE code_fails_since
            END,
            code_expires_at = CASE
                WHEN code_attempts + 1 >= @maxAttempts
                     OR (code_fails_since IS NOT NULL AND code_fails_since > @failWindowStart AND code_fails_24h + 1 >= @maxFails24h)
                    THEN @now
                ELSE code_expires_at
            END,
            code_locked_until = CASE
                WHEN code_fails_since IS NOT NULL AND code_fails_since > @failWindowStart AND code_fails_24h + 1 >= @maxFails24h
                    THEN @lock24h
                WHEN code_attempts + 1 >= @maxAttempts
                    THEN @lock15m
                ELSE code_locked_until
            END
        WHERE id = @id
          AND used_at IS NULL
          AND completion_token_hash IS NULL
          AND code_expires_at > @now
          AND (code_locked_until IS NULL OR code_locked_until <= @now)
          AND code_attempts < @maxAttempts
        RETURNING code_attempts, code_fails_24h, code_locked_until
        """;

    public async Task<SignupLinkCheckResult> CheckLinkAsync(string rawToken, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrEmpty(rawToken) || rawToken.Length > SignupPolicy.MaxTokenInputLength)
        {
            return SignupLinkCheckResult.LinkExpired();
        }

        var now = time.GetUtcNow();
        var tokenHash = SignupCrypto.HashToken(rawToken);
        var row = await db.SignupRequests.AsNoTracking()
            .Where(x => x.TokenHash == tokenHash)
            .Select(x => new { x.Email, x.ExpiresAt, x.UsedAt })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null || row.UsedAt is not null || row.ExpiresAt <= now)
        {
            return SignupLinkCheckResult.LinkExpired();
        }

        var alreadyExists = await db.Users.AsNoTracking()
            .AnyAsync(u => u.Email == row.Email, cancellationToken);
        if (alreadyExists)
        {
            return SignupLinkCheckResult.AlreadyRegistered();
        }

        return SignupLinkCheckResult.Ok(new SignupLinkCheckResponse(
            SignupCrypto.MaskEmail(row.Email),
            row.ExpiresAt));
    }

    public async Task<VerifyCodeResult> VerifyCodeAsync(
        string normalizedEmail,
        string code,
        CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var row = await db.SignupRequests.AsNoTracking()
            .Where(x => x.Email == normalizedEmail)
            .OrderByDescending(x => x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .Select(x => new
            {
                x.Id,
                x.CodeHash,
                x.CodeExpiresAt,
                x.CodeLockedUntil,
                x.CompletionTokenHash,
                x.UsedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null)
        {
            return VerifyCodeResult.LinkExpired();
        }

        if (row.CodeLockedUntil is { } lockedUntil && lockedUntil > now)
        {
            return VerifyCodeResult.Locked(RetryAfterSeconds(lockedUntil, now));
        }

        if (row.CodeExpiresAt <= now || row.CompletionTokenHash is not null || row.UsedAt is not null)
        {
            return VerifyCodeResult.LinkExpired();
        }

        var hmacKey = options.Value.GetCodeHmacKeyBytes();
        var expectedHash = SignupCrypto.HashCode(hmacKey, row.Id, code);
        if (!CryptographicOperations.FixedTimeEquals(expectedHash, row.CodeHash))
        {
            return await RecordCodeFailureAsync(row.Id, now, cancellationToken);
        }

        var rawCompletionToken = SignupCrypto.GenerateCompletionToken();
        var completionHash = SignupCrypto.HashToken(rawCompletionToken);
        var completionExpiresAt = now + SignupPolicy.CompletionTokenLifetime;

        // UPDATE có điều kiện completion_token_hash IS NULL: hai request đúng cùng lúc chỉ một bên nhận vé.
        var updated = await db.SignupRequests
            .Where(x => x.Id == row.Id
                && x.UsedAt == null
                && x.CompletionTokenHash == null
                && x.CodeExpiresAt > now
                && (x.CodeLockedUntil == null || x.CodeLockedUntil <= now))
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.CompletionTokenHash, completionHash)
                .SetProperty(x => x.CompletionExpiresAt, completionExpiresAt), cancellationToken);

        if (updated == 0)
        {
            return await ResolveConcurrentVerifyResultAsync(row.Id, now, cancellationToken);
        }

        return VerifyCodeResult.Ok(new VerifyCodeResponse(rawCompletionToken, completionExpiresAt));
    }

    public async Task<CompleteSignupResult> CompleteAsync(
        string? linkToken,
        string? completionToken,
        string displayName,
        string password,
        string? userAgent,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;
        var isLink = linkToken is not null;
        var rawToken = isLink ? linkToken! : completionToken!;

        if (string.IsNullOrEmpty(rawToken) || rawToken.Length > SignupPolicy.MaxTokenInputLength)
        {
            return CompleteSignupResult.LinkExpired();
        }

        var now = time.GetUtcNow();
        var tokenHash = SignupCrypto.HashToken(rawToken);
        var row = await (isLink
            ? db.SignupRequests.AsNoTracking().Where(x => x.TokenHash == tokenHash)
            : db.SignupRequests.AsNoTracking().Where(x => x.CompletionTokenHash == tokenHash))
            .Select(x => new
            {
                x.Id,
                x.Email,
                x.Language,
                x.ExpiresAt,
                x.CompletionExpiresAt,
                x.UsedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null || row.UsedAt is not null || (isLink ? row.ExpiresAt <= now : row.CompletionExpiresAt is null || row.CompletionExpiresAt <= now))
        {
            return CompleteSignupResult.LinkExpired();
        }

        var pwned = await pwnedPasswordChecker.CheckAsync(password, cancellationToken);
        if (pwned == PwnedPasswordResult.Pwned)
        {
            return CompleteSignupResult.PasswordPwned();
        }

        // Băm mật khẩu trước khi mở transaction để không giữ khóa chỗ toàn cục trong lúc chạy PBKDF2.
        var placeholder = new User
        {
            Email = row.Email,
            EmailVerifiedAt = now,
            DisplayName = displayName,
            SecurityStamp = "",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var passwordHash = passwordHasher.HashPassword(placeholder, password);
        var securityStamp = SignupCrypto.GenerateSecurityStamp();

        var slotLockKey = SignupCrypto.AdvisoryLockKey(SlotLockScope, SlotLockName);
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({slotLockKey})", cancellationToken);
        // Lấy lại giờ sau khi gọi HIBP, băm mật khẩu và lấy khóa chỗ để không dùng link vừa hết hạn.
        var txNow = time.GetUtcNow();

        var userCount = await db.Users.AsNoTracking().CountAsync(cancellationToken);
        if (userCount >= options.Value.MaxAccounts)
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompleteSignupResult.SignupClosed();
        }

        var marked = isLink
            ? await db.SignupRequests
                .Where(x => x.Id == row.Id && x.UsedAt == null && x.ExpiresAt > txNow)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, txNow), cancellationToken)
            : await db.SignupRequests
                .Where(x => x.Id == row.Id && x.UsedAt == null && x.CompletionExpiresAt > txNow)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, txNow), cancellationToken);

        if (marked == 0)
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompleteSignupResult.LinkExpired();
        }

        var alreadyExists = await db.Users.AsNoTracking()
            .AnyAsync(u => u.Email == row.Email, cancellationToken);
        if (alreadyExists)
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompleteSignupResult.AlreadyRegistered();
        }

        var user = new User
        {
            Email = row.Email,
            EmailVerifiedAt = txNow,
            DisplayName = displayName,
            PasswordHash = passwordHash,
            SecurityStamp = securityStamp,
            UiLanguage = row.Language,
            UiTheme = UiTheme.System,
            AiEnabled = true,
            Status = AccountStatus.Active,
            CreatedAt = txNow,
            UpdatedAt = txNow,
        };
        db.Users.Add(user);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            await transaction.RollbackAsync(cancellationToken);
            return CompleteSignupResult.AlreadyRegistered();
        }

        // Vô hiệu mã 6 số của mọi dòng cùng email sau khi tài khoản đã được tạo.
        await db.SignupRequests
            .Where(x => x.Email == row.Email && x.CodeExpiresAt > txNow)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.CodeExpiresAt, txNow), cancellationToken);

        // Tạo phiên trong cùng transaction (spec): lỗi ở đây thì không có tài khoản nửa vời, link còn dùng lại được.
        var tokens = await sessions.CreateAsync(user.Id, userAgent, normalizedIp, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return CompleteSignupResult.Created(new LoginResponse(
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

    private async Task<VerifyCodeResult> RecordCodeFailureAsync(
        Guid signupRequestId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var utcNow = now.ToUniversalTime();
        var connection = db.Database.GetDbConnection();
        var shouldClose = connection.State != ConnectionState.Open;
        if (shouldClose)
        {
            await db.Database.OpenConnectionAsync(cancellationToken);
        }

        short? newAttempts = null;
        DateTimeOffset? newLockedUntil = null;
        try
        {
            await using var command = connection.CreateCommand();
            command.CommandText = RecordCodeFailureSql;
            command.Transaction = db.Database.CurrentTransaction?.GetDbTransaction();

            AddParameter(command, "id", signupRequestId);
            AddParameter(command, "now", utcNow);
            AddParameter(command, "failWindowStart", utcNow - SignupPolicy.CodeFailWindow);
            AddParameter(command, "lock15m", utcNow + SignupPolicy.CodeLock15Minutes);
            AddParameter(command, "lock24h", utcNow + SignupPolicy.CodeLock24Hours);
            AddParameter(command, "maxAttempts", SignupPolicy.MaxCodeAttempts);
            AddParameter(command, "maxFails24h", SignupPolicy.MaxCodeFails24h);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
            {
                newAttempts = reader.GetInt16(0);
                newLockedUntil = reader.IsDBNull(2) ? null : reader.GetFieldValue<DateTimeOffset>(2);
            }
        }
        finally
        {
            if (shouldClose)
            {
                await db.Database.CloseConnectionAsync();
            }
        }

        if (newAttempts is null)
        {
            return await ResolveConcurrentVerifyResultAsync(signupRequestId, now, cancellationToken);
        }

        if (newLockedUntil is { } lockedUntil && lockedUntil > now)
        {
            return VerifyCodeResult.Locked(RetryAfterSeconds(lockedUntil, now));
        }

        return VerifyCodeResult.InvalidCode(Math.Max(0, SignupPolicy.MaxCodeAttempts - newAttempts.Value));
    }

    private async Task<VerifyCodeResult> ResolveConcurrentVerifyResultAsync(
        Guid signupRequestId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var lockedUntil = await db.SignupRequests.AsNoTracking()
            .Where(x => x.Id == signupRequestId)
            .Select(x => x.CodeLockedUntil)
            .FirstOrDefaultAsync(cancellationToken);

        return lockedUntil is { } until && until > now
            ? VerifyCodeResult.Locked(RetryAfterSeconds(until, now))
            : VerifyCodeResult.LinkExpired();
    }

    private static int RetryAfterSeconds(DateTimeOffset until, DateTimeOffset now) =>
        Math.Max(1, (int)Math.Ceiling((until - now).TotalSeconds));

    private static void AddParameter(System.Data.Common.DbCommand command, string name, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value;
        command.Parameters.Add(parameter);
    }
}
