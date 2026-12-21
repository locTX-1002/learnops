using System.Net;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Platform.Contracts;

public sealed record QueuedEmail(
    Guid Id,
    EmailKind Kind,
    string ToEmail,
    Guid? UserId,
    IPAddress? RequestIp,
    string? Payload,
    UiLanguage Language,
    DateTimeOffset ClaimedUntil);

/// <summary>Chữ thường, chưa mã hóa HTML. Phần dựng email tự mã hóa.</summary>
public sealed record EmailContent(
    string Subject,
    IReadOnlyList<string> Paragraphs,
    string? ActionUrl = null,
    string? ActionLabel = null,
    IReadOnlyList<string>? FooterParagraphs = null);

/// <summary>
/// Module sở hữu loại email nào thì viết nội dung loại đó. Được gọi ngay lúc gửi, nên link và mã tạo ở đây (BR-29).
/// Ngôn ngữ của email được truyền qua <see cref="QueuedEmail.Language"/> và cũng được đặt sẵn ở CurrentUICulture.
/// </summary>
public interface IEmailComposer
{
    EmailKind Kind { get; }

    Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken);
}
