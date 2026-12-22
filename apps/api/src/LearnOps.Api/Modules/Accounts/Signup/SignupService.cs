using System.Net;
using System.Net.Sockets;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>
/// Nghiệp vụ yêu cầu đăng ký: Turnstile -> còn chỗ (BR-37) -> hạn mức email (BR-29)
/// -> khóa theo email + kiểm BR-24 -> xếp outbox -> trả 202 giống nhau cho mọi email.
/// </summary>
public sealed class SignupService(
    LearnOpsDbContext db,
    ITurnstileVerifier turnstile,
    IEmailQuota emailQuota,
    IEmailOutbox emailOutbox,
    IOptions<SignupOptions> options,
    TimeProvider time,
    ILogger<SignupService> logger)
{
    public const string OutboxLockScope = "signup-outbox";

    private static readonly EmailKind[] Br24Kinds =
        [EmailKind.SignupLink, EmailKind.AlreadyRegistered, EmailKind.ResetPassword];

    private static readonly string[] Br24KindTexts =
        Br24Kinds.Select(SnakeCaseEnumConverter<EmailKind>.ToText).ToArray();

    public async Task<SignupResult> RequestSignupAsync(
        string normalizedEmail,
        UiLanguage language,
        string? turnstileToken,
        IPAddress clientIp,
        CancellationToken cancellationToken = default)
    {
        var normalizedIp = clientIp.IsIPv4MappedToIPv6 ? clientIp.MapToIPv4() : clientIp;
        var verify = await turnstile.VerifyAsync(turnstileToken, normalizedIp, cancellationToken);
        if (verify == TurnstileResult.Failed)
        {
            return SignupResult.TurnstileRequired();
        }

        // BR-37: đếm toàn bộ users (mọi tài khoản đều đã xác minh, BR-39).
        var userCount = await db.Users.AsNoTracking().CountAsync(cancellationToken);
        if (userCount >= options.Value.MaxAccounts)
        {
            return SignupResult.SignupClosed();
        }

        var now = time.GetUtcNow();
        var quota = await emailQuota.GetStateAsync(now, cancellationToken);
        if (quota.IsBlocked(EmailKind.SignupLink))
        {
            var retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((quota.RetryAt!.Value - now).TotalSeconds));
            logger.LogWarning("Hết hạn mức email đăng ký, từ chối yêu cầu (chờ {RetryAfterSeconds} giây)", retryAfterSeconds);
            return SignupResult.EmailQuotaExhausted(retryAfterSeconds);
        }

        await EnqueueIfWithinBr24Async(normalizedEmail, language, normalizedIp, now, cancellationToken);

        return SignupResult.Accepted(new SignupResponse(
            now + SignupPolicy.CodeLifetime,
            now + SignupPolicy.ResendCooldown));
    }

    private async Task EnqueueIfWithinBr24Async(
        string email,
        UiLanguage language,
        IPAddress clientIp,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var lockKey = SignupCrypto.AdvisoryLockKey(OutboxLockScope, email);

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        // Khóa theo email để hai request cùng email không cùng thấy 2 rồi cùng xếp thành 4.
        // Theo IP không khóa: chấp nhận lệch vài email khi đua ở quy mô < 1 QPS.
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({lockKey})", cancellationToken);

        if (!await IsWithinBr24Async(db, email, clientIp, now, cancellationToken))
        {
            await transaction.CommitAsync(cancellationToken);
            return;
        }

        var existingUserId = await db.Users.AsNoTracking()
            .Where(u => u.Email == email)
            .Select(u => (Guid?)u.Id)
            .FirstOrDefaultAsync(cancellationToken);

        // Không ghi token, link hay mã vào payload; composer tạo chúng ngay lúc worker gửi (BR-29).
        var kind = existingUserId is not null ? EmailKind.AlreadyRegistered : EmailKind.SignupLink;
        emailOutbox.Enqueue(new EmailRequest(
            kind,
            email,
            language,
            UserId: existingUserId,
            RequestIp: clientIp));

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    internal static async Task<bool> IsWithinBr24Async(
        LearnOpsDbContext db,
        string email,
        IPAddress normalizedIp,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var windowStart = now - SignupPolicy.EmailWindow;
        var networkCidr = ToNetworkCidr(normalizedIp);

        var emailCount = await db.EmailOutbox.AsNoTracking()
            .CountAsync(
                x => x.CreatedAt >= windowStart && x.ToEmail == email && Br24Kinds.Contains(x.Kind),
                cancellationToken);
        if (emailCount >= SignupPolicy.MaxEmailsPerHourPerAddress)
        {
            return false;
        }

        var ipCount = await db.Database
            .SqlQuery<int>(
                $"""
                SELECT COUNT(*)::int AS "Value"
                FROM email_outbox
                WHERE created_at >= {windowStart}
                  AND kind = ANY ({Br24KindTexts})
                  AND request_ip <<= {networkCidr}::inet
                """)
            .SingleAsync(cancellationToken);
        return ipCount < SignupPolicy.MaxEmailsPerHourPerIp;
    }

    private static string ToNetworkCidr(IPAddress ip)
    {
        var key = ClientIp.ToLimitKey(ip);
        var prefix = key.AddressFamily == AddressFamily.InterNetwork ? 32 : 64;
        return $"{key}/{prefix}";
    }
}
