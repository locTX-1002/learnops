namespace LearnOps.Api.Modules.Platform.Email;

public sealed record EmailMessage(string To, string Subject, string Text, string Html);

/// <summary>Nơi gửi email, chọn bằng EMAIL_PROVIDER (ADR-0007).</summary>
public interface IEmailSender
{
    /// <param name="message">Email đã dựng xong.</param>
    /// <param name="idempotencyKey">Cùng khóa và cùng nội dung thì nhà cung cấp chỉ gửi một lần.</param>
    /// <param name="cancellationToken">Hủy khi quá giờ hoặc API dừng.</param>
    /// <exception cref="EmailSendException">Nhà cung cấp từ chối.</exception>
    Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken);
}

/// <summary>
/// Reason được ghi vào DB và log nên chỉ gồm mã lỗi: thông báo gốc của máy chủ mail hay kèm địa chỉ người nhận (NFR-07).
/// </summary>
public sealed class EmailSendException(string reason, bool quotaExceeded = false) : Exception(reason)
{
    public string Reason => Message;

    public bool QuotaExceeded { get; } = quotaExceeded;
}
