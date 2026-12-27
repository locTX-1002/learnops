using System.Globalization;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>
/// Gửi mọi email đã đến hạn theo ADR-0006: nhận việc bằng một câu UPDATE ngắn, gửi khi không giữ transaction nào,
/// rồi ghi kết quả có điều kiện để không đè lên bên đã nhận lại.
/// </summary>
public sealed class EmailDispatcher(
    IServiceScopeFactory scopes, IEmailSender sender, EmailContentSealer sealer, TimeProvider time, ILogger<EmailDispatcher> logger)
{
    public const string ContentUnreadableError = "content_unreadable";

    /// <param name="dueBefore">Bỏ qua email hẹn sau mốc này; để trống thì tính theo giờ hiện tại.</param>
    /// <param name="onSetupError">Gọi khi gặp lỗi thử lại không tự hết (sai khóa gửi, không giải mã được nội dung), kèm mã lỗi.</param>
    /// <param name="only">Chỉ gửi loại này; để trống thì gửi mọi loại có nơi dựng nội dung.</param>
    /// <returns>Lúc cần kiểm hàng đợi lần nữa, hoặc null nếu không còn gì chờ.</returns>
    public async Task<DateTimeOffset?> DispatchDueAsync(
        CancellationToken cancellationToken, DateTimeOffset? dueBefore = null, Action<string>? onSetupError = null, EmailKind? only = null)
    {
        await using (var initScope = scopes.CreateAsyncScope())
        {
            var db = initScope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
            await CloseDeadEmailsAsync(db, cancellationToken);
        }

        // Mỗi email chạy trong một DI scope (và DbContext) riêng để lỗi ChangeTracker không rò sang email sau.
        while (true)
        {
            await using var emailScope = scopes.CreateAsyncScope();
            var db = emailScope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
            var composers = emailScope.ServiceProvider.GetServices<IEmailComposer>()
                .Where(composer => only is null || composer.Kind == only)
                .ToDictionary(composer => composer.Kind);
            var email = await ClaimNextAsync(db, composers.Keys, dueBefore, cancellationToken);
            if (email is null)
            {
                return await FindNextCheckAsync(db, cancellationToken);
            }

            await SendAsync(db, email, composers[email.Kind], onSetupError, cancellationToken);
        }
    }

    /// <summary>Bỏ email quá hạn và email đã hết lượt mà bên gửi chết giữa chừng.</summary>
    private async Task CloseDeadEmailsAsync(LearnOpsDbContext db, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var idle = db.EmailOutbox.Where(x =>
            x.Status == EmailStatus.Queued || x.Status == EmailStatus.Deferred
            || (x.Status == EmailStatus.Sending && x.ClaimedUntil < now));

        var failed = await idle
            .Where(x => x.Status == EmailStatus.Sending && x.Attempts >= EmailPolicy.MaxAttempts)
            .ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Failed)
                    .SetProperty(x => x.ContentSealed, (byte[]?)null),
                cancellationToken);
        var expired = await idle
            .Where(x => x.ExpiresAt <= now)
            .ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Expired)
                    .SetProperty(x => x.ContentSealed, (byte[]?)null),
                cancellationToken);

        if (failed + expired > 0)
        {
            logger.LogWarning("Bỏ {Expired} email quá hạn, {Failed} email hết lượt gửi", expired, failed);
        }
    }

    /// <summary>Khóa chung của mọi bên gửi (API, job), giữ trong transaction ngắn lúc đếm hạn mức và nhận việc.</summary>
    private const long QuotaLockKey = 0x4C4F_454D_4149_4C51; // "LOEMAILQ"

    private async Task<OutboxEmail?> ClaimNextAsync(
        LearnOpsDbContext db, IEnumerable<EmailKind> supportedKinds, DateTimeOffset? dueBefore, CancellationToken cancellationToken)
    {
        // Đếm và nhận trong cùng một transaction có khóa: hai bên không thể cùng thấy 99 rồi cùng gửi.
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({QuotaLockKey})", cancellationToken);
        var now = time.GetUtcNow();
        var blockedKinds = await FindKindsOverQuotaAsync(db, now, cancellationToken);
        var kinds = supportedKinds.Except(blockedKinds).Select(SnakeCaseEnumConverter<EmailKind>.ToText).ToArray();
        var claimedUntil = now + EmailPolicy.ClaimDuration;
        var dueAt = dueBefore < now ? dueBefore.Value : now;

        // SKIP LOCKED: API và job chạy cùng lúc thì mỗi email chỉ một bên nhận được.
        var claimed = await db.EmailOutbox.FromSql(
            $"""
            UPDATE email_outbox SET status = 'sending', claimed_until = {claimedUntil}, attempts = attempts + 1
            WHERE id = (
              SELECT id FROM email_outbox
              WHERE kind = ANY ({kinds}) AND expires_at > {now} AND attempts < {EmailPolicy.MaxAttempts}
                AND ((status IN ('queued', 'deferred') AND scheduled_for <= {dueAt})
                  OR (status = 'sending' AND claimed_until < {now}))
              ORDER BY priority, scheduled_for
              LIMIT 1
              FOR UPDATE SKIP LOCKED)
            RETURNING *
            """).AsNoTracking().ToListAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return claimed.SingleOrDefault();
    }

    private async Task<EmailKind[]> FindKindsOverQuotaAsync(LearnOpsDbContext db, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var state = await EmailQuota.EvaluateAsync(db, now, cancellationToken);
        if (state.ShouldDeferNotices)
        {
            await DeferNoticesAsync(db, now, state.DeferReason, cancellationToken);
        }

        return state.BlockedKinds;
    }

    /// <summary>Chỉ dời email thông báo; email có link hay mã cứ chờ, quá hạn thì bỏ (BR-29).</summary>
    private async Task DeferNoticesAsync(
        LearnOpsDbContext db, DateTimeOffset now, EmailQuotaDeferReason deferReason, CancellationToken cancellationToken)
    {
        var tomorrow = StartOfDay(now).AddDays(1);
        var deferred = await db.EmailOutbox
            .Where(x => EmailPolicy.DeferrableKinds.Contains(x.Kind) && x.ScheduledFor <= now
                && (x.Status == EmailStatus.Queued || x.Status == EmailStatus.Deferred))
            .ExecuteUpdateAsync(
                set => set.SetProperty(x => x.Status, EmailStatus.Deferred).SetProperty(x => x.ScheduledFor, tomorrow),
                cancellationToken);
        if (deferred > 0)
        {
            if (deferReason == EmailQuotaDeferReason.MonthlyLimit)
            {
                logger.LogWarning("Hết hạn mức {Limit} email tháng này, dời {Deferred} email sang ngày sau", EmailPolicy.MonthlyLimit, deferred);
            }
            else
            {
                logger.LogWarning("Hết hạn mức {Limit} email hôm nay, dời {Deferred} email sang ngày sau", EmailPolicy.DailyLimit, deferred);
            }
        }
    }

    private async Task SendAsync(
        LearnOpsDbContext db, OutboxEmail email, IEmailComposer composer, Action<string>? onSetupError, CancellationToken cancellationToken)
    {
        using var timeout = new CancellationTokenSource(EmailPolicy.SendTimeout, time);
        using var either = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token, cancellationToken);
        var handedToProvider = false;
        try
        {
            EmailContent content;
            if (email.ContentSealed is not null)
            {
                var unsealed = sealer.Unseal(email.Id, email.ContentSealed);
                if (unsealed is null)
                {
                    using var failWrite = new CancellationTokenSource(EmailPolicy.ResultWriteTimeout, time);
                    var updated = await StillClaimed(db, email).ExecuteUpdateAsync(
                        set => set
                            .SetProperty(x => x.Status, EmailStatus.Failed)
                            .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                            .SetProperty(x => x.LastError, ContentUnreadableError)
                            .SetProperty(x => x.ContentSealed, (byte[]?)null),
                        failWrite.Token);
                    if (updated == 0)
                    {
                        logger.LogWarning("Mất quyền giữ email {Kind} {EmailId} khi không giải mã được nội dung, bỏ qua", email.Kind, email.Id);
                    }
                    else
                    {
                        logger.LogWarning("Không giải mã được nội dung email {Kind} {EmailId}, đánh dấu lỗi", email.Kind, email.Id);
                        onSetupError?.Invoke(ContentUnreadableError);
                    }

                    return;
                }

                content = unsealed;
            }
            else
            {
                CultureInfo.CurrentUICulture = new CultureInfo(email.Language == UiLanguage.En ? "en" : "vi");
                var claimedUntil = email.ClaimedUntil
                    ?? throw new InvalidOperationException($"Email {email.Id} ở trạng thái sending nhưng thiếu claimed_until.");
                var queued = new QueuedEmail(
                    email.Id, email.Kind, email.ToEmail, email.UserId, email.RequestIp, email.Payload, email.Language, claimedUntil);
                content = await composer.ComposeAsync(queued, either.Token);
                var sealedContent = sealer.Seal(email.Id, content);
                var updated = await StillClaimed(db, email).ExecuteUpdateAsync(
                    set => set.SetProperty(x => x.ContentSealed, sealedContent),
                    either.Token);
                if (updated == 0)
                {
                    logger.LogWarning("Mất quyền giữ email {Kind} {EmailId} trước khi gửi, bỏ qua", email.Kind, email.Id);
                    return;
                }
            }

            handedToProvider = true;
            await sender.SendAsync(EmailRenderer.Render(email.ToEmail, content), $"outbox/{email.Id}", either.Token);
        }
        catch (EmailClaimLostException)
        {
            logger.LogWarning("Mất quyền giữ email {Kind} {EmailId} khi dựng nội dung, bỏ qua", email.Kind, email.Id);
            return;
        }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested)
        {
            if (error is EmailSendException { AccessDenied: true } denied)
            {
                onSetupError?.Invoke(denied.Reason);
            }

            await RecordFailureAsync(db, email, error, cancellationToken);
            return;
        }
        catch (Exception) when (!handedToProvider)
        {
            // API đang dừng trước khi gửi: trả email về hàng đợi, không tính lượt.
            await ReleaseClaimAsync(db, email);
            throw;
        }
        catch (Exception) when (handedToProvider)
        {
            // API dừng trong lúc gửi: không biết nhà cung cấp đã nhận chưa. Không ghi "sent"; để hết hạn nhận
            // (2 phút) rồi gửi lại với cùng Idempotency-Key, nhà cung cấp tự bỏ bản trùng.
            logger.LogWarning("API dừng khi đang gửi email {EmailId}, sẽ gửi lại với cùng khóa", email.Id);
            throw;
        }

        // Chỉ tới đây khi sender.SendAsync trả về bình thường (mọi exception ở trên đều ném tiếp):
        // nhà cung cấp đã nhận, ghi "sent" kể cả khi API đang dừng, nếu không email sẽ bị gửi lần nữa.
        using var write = new CancellationTokenSource(EmailPolicy.ResultWriteTimeout, time);
        var sentAt = time.GetUtcNow();
        var sentUpdated = await StillClaimed(db, email).ExecuteUpdateAsync(
            set => set
                .SetProperty(x => x.Status, EmailStatus.Sent)
                .SetProperty(x => x.SentAt, sentAt)
                .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                .SetProperty(x => x.LastError, (string?)null)
                .SetProperty(x => x.ContentSealed, (byte[]?)null),
            write.Token);
        if (sentUpdated == 0)
        {
            // Bên nhận lại sẽ gửi cùng Idempotency-Key nên nhà cung cấp không gửi đôi; ở đây chỉ không được ghi đè trạng thái.
            logger.LogWarning("Mất quyền giữ email {Kind} {EmailId} sau khi nhà cung cấp đã nhận, bên đang giữ sẽ ghi kết quả", email.Kind, email.Id);
            return;
        }

        logger.LogInformation("Đã gửi email {Kind} {EmailId}", email.Kind, email.Id);
    }

    private async Task ReleaseClaimAsync(LearnOpsDbContext db, OutboxEmail email)
    {
        using var write = new CancellationTokenSource(EmailPolicy.ResultWriteTimeout, time);
        await StillClaimed(db, email).ExecuteUpdateAsync(
            set => set
                .SetProperty(x => x.Status, EmailStatus.Queued)
                .SetProperty(x => x.Attempts, x => x.Attempts - 1)
                .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null),
            write.Token);
    }

    private async Task RecordFailureAsync(LearnOpsDbContext db, OutboxEmail email, Exception error, CancellationToken cancellationToken)
    {
        // Không ghi nguyên exception: lỗi của máy chủ mail hay kèm địa chỉ người nhận (NFR-07).
        var reason = (error as EmailSendException)?.Reason ?? error.GetType().Name;
        reason = reason.Length <= EmailPolicy.MaxErrorLength ? reason : reason[..EmailPolicy.MaxErrorLength];
        var now = time.GetUtcNow();

        if (error is EmailSendException { QuotaExceeded: true } && EmailPolicy.DeferrableKinds.Contains(email.Kind))
        {
            var tomorrow = StartOfDay(now).AddDays(1);
            await StillClaimed(db, email).ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Deferred)
                    .SetProperty(x => x.ScheduledFor, tomorrow)
                    .SetProperty(x => x.Attempts, x => x.Attempts - 1)
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.LastError, reason),
                cancellationToken);
            logger.LogWarning("Nhà cung cấp báo hết hạn mức, dời email {EmailId} sang ngày sau", email.Id);
            return;
        }

        if (error is EmailSendException { QuotaExceeded: true })
        {
            // Email có link hay mã không dời sang ngày sau (BR-29): thử lại lúc hạn mức ngày mới mở (00:00 UTC)
            // nếu link còn hạn, không thì chờ tới lúc quá hạn rồi bỏ; không đốt lượt thử, không bật cảnh báo gửi lỗi.
            var tomorrow = StartOfDay(now).AddDays(1);
            var quotaRetryAt = email.ExpiresAt < tomorrow ? email.ExpiresAt : tomorrow;
            await StillClaimed(db, email).ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Queued)
                    .SetProperty(x => x.ScheduledFor, quotaRetryAt)
                    .SetProperty(x => x.Attempts, x => x.Attempts - 1)
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.LastError, reason),
                cancellationToken);
            logger.LogWarning("Nhà cung cấp báo hết hạn mức, email {EmailId} chờ tới lúc quá hạn", email.Id);
            return;
        }

        var isLast = email.Attempts >= EmailPolicy.MaxAttempts;
        if (isLast)
        {
            await StillClaimed(db, email).ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Failed)
                    .SetProperty(x => x.ScheduledFor, email.ScheduledFor)
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.LastError, reason)
                    .SetProperty(x => x.ContentSealed, (byte[]?)null),
                cancellationToken);
        }
        else
        {
            await StillClaimed(db, email).ExecuteUpdateAsync(
                set => set
                    .SetProperty(x => x.Status, EmailStatus.Queued)
                    .SetProperty(x => x.ScheduledFor, now + EmailPolicy.RetryDelay(email.Attempts))
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.LastError, reason),
                cancellationToken);
        }
        logger.Log(
            isLast ? LogLevel.Error : LogLevel.Warning,
            "Gửi email {Kind} {EmailId} lỗi lần {Attempt}: {Reason}", email.Kind, email.Id, email.Attempts, reason);
    }

    private static IQueryable<OutboxEmail> StillClaimed(LearnOpsDbContext db, OutboxEmail email) =>
        db.EmailOutbox.Where(x => x.Id == email.Id && x.Status == EmailStatus.Sending && x.ClaimedUntil == email.ClaimedUntil);

    private async Task<DateTimeOffset?> FindNextCheckAsync(LearnOpsDbContext db, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var tomorrow = StartOfDay(now).AddDays(1);
        return await db.EmailOutbox
            .Where(x => x.Status == EmailStatus.Queued || x.Status == EmailStatus.Deferred || x.Status == EmailStatus.Sending)
            // Nhận hết hạn hoặc đến hạn mà vẫn còn đây (bị chặn vì hạn mức): chờ ngày mới hoặc lúc quá hạn, không thử lại mỗi giây.
            .Select(x => (DateTimeOffset?)(x.Status == EmailStatus.Sending && x.ClaimedUntil > now ? x.ClaimedUntil!.Value
                : x.Status != EmailStatus.Sending && x.ScheduledFor > now ? x.ScheduledFor
                : x.ExpiresAt < tomorrow ? x.ExpiresAt : tomorrow))
            .MinAsync(cancellationToken);
    }

    /// <summary>Hạn mức tính theo ngày UTC, theo mốc của nhà cung cấp (BR-29, BR-44).</summary>
    private static DateTimeOffset StartOfDay(DateTimeOffset now) => new(now.UtcDateTime.Date, TimeSpan.Zero);
}
