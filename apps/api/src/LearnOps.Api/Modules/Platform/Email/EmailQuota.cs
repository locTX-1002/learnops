using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Phần chỉ đọc tính hạn mức email theo ngày/tháng UTC (BR-29), dùng chung cho dispatcher và API.</summary>
public sealed class EmailQuota(LearnOpsDbContext db) : IEmailQuota
{
    public Task<EmailQuotaState> GetStateAsync(DateTimeOffset now, CancellationToken cancellationToken = default) =>
        EvaluateAsync(db, now, cancellationToken);

    public static async Task<EmailQuotaState> EvaluateAsync(
        LearnOpsDbContext db, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var today = StartOfDay(now);
        var tomorrow = today.AddDays(1);
        var month = new DateTimeOffset(now.UtcDateTime.Year, now.UtcDateTime.Month, 1, 0, 0, 0, TimeSpan.Zero);
        var nextMonth = month.AddMonths(1);
        var sentToday = db.EmailOutbox.Where(x => x.Status == EmailStatus.Sent && x.SentAt >= today);

        // Email bên khác đang gửi chỉ chặn nhận thêm, không làm dời email: nó có thể gửi lỗi và trả lại chỗ.
        var inFlight = db.EmailOutbox.Where(x => x.Status == EmailStatus.Sending && x.ClaimedUntil > now);
        var sent = await sentToday.CountAsync(cancellationToken);
        var sentMonth = await db.EmailOutbox.CountAsync(x => x.Status == EmailStatus.Sent && x.SentAt >= month, cancellationToken);
        if (sentMonth >= EmailPolicy.MonthlyLimit)
        {
            return new EmailQuotaState(
                Enum.GetValues<EmailKind>(), ShouldDeferNotices: true, nextMonth, EmailQuotaDeferReason.MonthlyLimit);
        }

        if (sent >= EmailPolicy.DailyLimit)
        {
            return new EmailQuotaState(
                Enum.GetValues<EmailKind>(), ShouldDeferNotices: true, tomorrow, EmailQuotaDeferReason.DailyLimit);
        }

        var sending = await inFlight.CountAsync(cancellationToken);
        if (sent + sending >= EmailPolicy.DailyLimit)
        {
            return new EmailQuotaState(Enum.GetValues<EmailKind>(), ShouldDeferNotices: false, tomorrow);
        }

        if (sentMonth + sending >= EmailPolicy.MonthlyLimit)
        {
            return new EmailQuotaState(Enum.GetValues<EmailKind>(), ShouldDeferNotices: false, tomorrow);
        }

        // Cuối tháng: chừa chỗ cho người đã có tài khoản lấy lại được quyền truy cập (BR-29).
        if (sentMonth + sending >= EmailPolicy.MonthlyLimit - EmailPolicy.MonthlyReserve)
        {
            return new EmailQuotaState(
                Enum.GetValues<EmailKind>().Except(EmailPolicy.MonthlyReserveKinds).ToArray(),
                ShouldDeferNotices: false,
                nextMonth);
        }

        var signups = await sentToday.CountAsync(x => EmailPolicy.SignupKinds.Contains(x.Kind), cancellationToken)
            + await inFlight.CountAsync(x => EmailPolicy.SignupKinds.Contains(x.Kind), cancellationToken);
        return signups < EmailPolicy.DailySignupLimit
            ? new EmailQuotaState([], ShouldDeferNotices: false, RetryAt: null)
            : new EmailQuotaState(EmailPolicy.SignupKinds, ShouldDeferNotices: false, tomorrow);
    }

    /// <summary>Hạn mức tính theo ngày UTC, theo mốc của nhà cung cấp (BR-29, BR-44).</summary>
    public static DateTimeOffset StartOfDay(DateTimeOffset now) => new(now.UtcDateTime.Date, TimeSpan.Zero);
}
