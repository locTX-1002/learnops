using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Accounts.Signup;

public sealed record CreatedSignupCredentials(string? RawLinkToken, string? RawCode);

/// <summary>
/// Tạo dòng signup_requests ngay lúc worker gửi email: khóa theo email, chép bộ đếm sai từ dòng trước,
/// vô hiệu mã của mọi dòng cũ (giữ nguyên link cũ theo BR-39), rồi commit trước khi trả nội dung email.
/// </summary>
public sealed class SignupRequestFactory(
    LearnOpsDbContext db,
    IEmailOutbox outbox,
    IOptions<SignupOptions> options,
    TimeProvider time)
{
    public const string RequestLockScope = "signup-request";

    public async Task<CreatedSignupCredentials> CreateAsync(
        QueuedEmail email,
        bool isRealSignup,
        CancellationToken cancellationToken)
    {
        var language = email.Language;
        var hmacKey = options.Value.GetCodeHmacKeyBytes();
        var lockKey = SignupCrypto.AdvisoryLockKey(RequestLockScope, email.ToEmail);

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        if (!await outbox.HoldClaimAsync(email.Id, email.ClaimedUntil, cancellationToken))
        {
            await transaction.RollbackAsync(cancellationToken);
            throw new EmailClaimLostException(email.Id);
        }

        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({lockKey})", cancellationToken);

        var now = time.GetUtcNow();
        var previous = await db.SignupRequests.AsNoTracking()
            .Where(x => x.Email == email.ToEmail)
            .OrderByDescending(x => x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .FirstOrDefaultAsync(cancellationToken);

        var (codeAttempts, codeFails24h, codeFailsSince, codeLockedUntil) = CopyCounters(previous, now);

        // Vô hiệu mã cũ nhưng không chạm expires_at của link cũ (BR-39).
        await db.SignupRequests
            .Where(x => x.Email == email.ToEmail && x.CodeExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.CodeExpiresAt, now), cancellationToken);

        var id = Guid.CreateVersion7();
        string? rawToken = null;
        string? rawCode = null;
        byte[] tokenHash;
        byte[] codeHash;

        if (isRealSignup)
        {
            rawToken = SignupCrypto.GenerateLinkToken();
            rawCode = SignupCrypto.GenerateCode();
            tokenHash = SignupCrypto.HashToken(rawToken);
            codeHash = SignupCrypto.HashCode(hmacKey, id, rawCode);
        }
        else
        {
            // Email đã có tài khoản: vẫn ghi dòng với hash ngẫu nhiên để bước nhập mã phản hồi giống email mới (BR-45).
            tokenHash = SignupCrypto.HashRandomToken();
            codeHash = SignupCrypto.HashRandomCode(hmacKey);
        }

        db.SignupRequests.Add(new SignupRequest
        {
            Id = id,
            Email = email.ToEmail,
            TokenHash = tokenHash,
            CodeHash = codeHash,
            CodeAttempts = codeAttempts,
            CodeFails24h = codeFails24h,
            CodeFailsSince = codeFailsSince,
            CodeLockedUntil = codeLockedUntil,
            CodeExpiresAt = now + SignupPolicy.CodeLifetime,
            ExpiresAt = now + SignupPolicy.LinkLifetime,
            Language = language,
            RequestIp = email.RequestIp,
            CreatedAt = now,
        });

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return new CreatedSignupCredentials(rawToken, rawCode);
    }

    private static (short Attempts, short Fails24h, DateTimeOffset? FailsSince, DateTimeOffset? LockedUntil) CopyCounters(
        SignupRequest? previous, DateTimeOffset now)
    {
        if (previous is null)
        {
            return (0, 0, null, null);
        }

        short attempts = 0;
        DateTimeOffset? lockedUntil = null;
        if (previous.CodeLockedUntil is { } prevLockedUntil)
        {
            if (prevLockedUntil > now)
            {
                lockedUntil = prevLockedUntil;
                attempts = previous.CodeAttempts;
            }
            // Hết hạn khóa nhập mã: code_attempts về 0 và code_locked_until null.
        }
        else
        {
            attempts = previous.CodeAttempts;
        }

        short fails24h = 0;
        DateTimeOffset? failsSince = null;
        if (previous.CodeFailsSince is { } prevFailsSince && prevFailsSince + SignupPolicy.CodeFailWindow > now)
        {
            fails24h = previous.CodeFails24h;
            failsSince = prevFailsSince;
        }

        return (attempts, fails24h, failsSince, lockedUntil);
    }
}
