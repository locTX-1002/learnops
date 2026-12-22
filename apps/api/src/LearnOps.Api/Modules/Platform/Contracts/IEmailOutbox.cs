using System.Net;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Platform.Contracts;

/// <param name="Payload">Dữ liệu hiển thị, lưu thành JSON. Không được chứa token, link, mã hay mật khẩu.</param>
public sealed record EmailRequest(
    EmailKind Kind, string ToEmail, UiLanguage Language, Guid? UserId = null, IPAddress? RequestIp = null, object? Payload = null);

/// <summary>Xếp email vào hàng đợi trong cùng transaction với nghiệp vụ; worker gửi ngay sau khi commit.</summary>
public interface IEmailOutbox
{
    /// <summary>Chỉ thêm vào DbContext; bên gọi tự SaveChanges.</summary>
    void Enqueue(EmailRequest request);

    /// <summary>
    /// Khóa dòng outbox (FOR UPDATE) trong transaction hiện tại và xác nhận worker vẫn giữ đúng lần nhận này.
    /// </summary>
    Task<bool> HoldClaimAsync(Guid outboxId, DateTimeOffset claimedUntil, CancellationToken cancellationToken);

    /// <summary>
    /// Hủy email cùng loại của người dùng đang ở trạng thái queued/deferred (không đụng sending);
    /// chạy trong transaction hiện tại của DbContext scoped.
    /// </summary>
    Task<int> CancelPendingAsync(Guid userId, EmailKind kind, CancellationToken cancellationToken);
}
