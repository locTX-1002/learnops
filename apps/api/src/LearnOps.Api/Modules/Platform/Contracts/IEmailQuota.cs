namespace LearnOps.Api.Modules.Platform.Contracts;

/// <summary>Lý do phải dời email thông báo khi chạm trần gửi thật (BR-29).</summary>
public enum EmailQuotaDeferReason
{
    None,
    DailyLimit,
    MonthlyLimit,
}

/// <summary>Trạng thái hạn mức gửi email chỉ đọc (BR-29).</summary>
/// <param name="BlockedKinds">Các loại email đang bị chặn gửi.</param>
/// <param name="ShouldDeferNotices">Cần dời email thông báo sang ngày sau (chỉ khi chạm trần gửi thật ngày hoặc tháng).</param>
/// <param name="RetryAt">Mốc UTC có thể thử lại cho các loại email bị chặn (00:00 UTC hôm sau hoặc đầu tháng sau).</param>
/// <param name="DeferReason">Trần nào đã chạm để ghi log đúng.</param>
public sealed record EmailQuotaState(
    EmailKind[] BlockedKinds,
    bool ShouldDeferNotices,
    DateTimeOffset? RetryAt,
    EmailQuotaDeferReason DeferReason = EmailQuotaDeferReason.None)
{
    public bool IsBlocked(EmailKind kind) => BlockedKinds.Contains(kind);
}

/// <summary>Hỏi hạn mức email trước khi xếp hàng (BR-29).</summary>
public interface IEmailQuota
{
    Task<EmailQuotaState> GetStateAsync(DateTimeOffset now, CancellationToken cancellationToken = default);
}
