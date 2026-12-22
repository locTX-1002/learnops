using System.Buffers.Text;
using System.Security.Cryptography;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Accounts.PasswordReset;

/// <summary>
/// Composer email đặt lại mật khẩu: sinh token ngay lúc worker gửi (BR-29), khóa outbox (ADR-0008),
/// vô hiệu mọi link đặt lại cũ còn hạn của user rồi thêm token mới hạn 30 phút.
/// </summary>
public sealed class ResetPasswordEmail(
    LearnOpsDbContext db,
    IEmailOutbox outbox,
    IOptions<SignupOptions> options,
    IStringLocalizer<PasswordResetEmailTexts> texts,
    TimeProvider time) : IEmailComposer
{
    public EmailKind Kind => EmailKind.ResetPassword;

    public async Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        if (email.UserId is not { } userId)
        {
            throw new InvalidOperationException($"Email đặt lại mật khẩu {email.Id} thiếu user_id.");
        }

        var lockKey = SignupCrypto.AdvisoryLockKey(PasswordResetPolicy.TokenLockScope, userId.ToString("N"));
        string rawToken;

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        // Xác nhận worker vẫn giữ đúng lần nhận trước khi vô hiệu token cũ (ADR-0008).
        if (!await outbox.HoldClaimAsync(email.Id, email.ClaimedUntil, cancellationToken))
        {
            await transaction.RollbackAsync(cancellationToken);
            throw new EmailClaimLostException(email.Id);
        }

        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({lockKey})", cancellationToken);

        var now = time.GetUtcNow();
        // Đặt lại là thao tác nhạy cảm: có link mới thì mọi link đặt lại cũ còn hạn phải hết hiệu lực.
        await db.OneTimeTokens
            .Where(t => t.UserId == userId
                && t.Purpose == OneTimeTokenPurpose.ResetPassword
                && t.UsedAt == null
                && t.ExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, now), cancellationToken);

        rawToken = PasswordResetPolicy.TokenPrefix + Base64Url.EncodeToString(
            RandomNumberGenerator.GetBytes(PasswordResetPolicy.RandomTokenBytes));

        db.OneTimeTokens.Add(new OneTimeToken
        {
            UserId = userId,
            Purpose = OneTimeTokenPurpose.ResetPassword,
            TokenHash = SignupCrypto.HashToken(rawToken),
            ExpiresAt = now + PasswordResetPolicy.LinkLifetime,
            CreatedAt = now,
        });

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var url = $"{options.Value.NormalizedPublicUrl}/reset-password?token={rawToken}";
        return new EmailContent(
            texts["reset_password.subject"],
            [texts["reset_password.intro"]],
            ActionUrl: url,
            ActionLabel: texts["reset_password.button"],
            FooterParagraphs:
            [
                texts["reset_password.fallback_link", url],
                texts["reset_password.ignore"],
            ]);
    }
}
