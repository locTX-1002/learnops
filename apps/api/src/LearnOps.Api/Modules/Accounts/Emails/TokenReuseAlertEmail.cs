using System.Globalization;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.Emails;

/// <summary>Trỏ tới AccountEmailTexts.resx (tiếng Việt, mặc định) và AccountEmailTexts.en.resx.</summary>
public sealed class AccountEmailTexts;

/// <summary>Dữ liệu ghi vào hàng đợi khi refresh token bị dùng lại và phiên bị thu hồi (BR-18).</summary>
public sealed record TokenReuseAlertPayload(string? Device, DateTimeOffset At);

public sealed class TokenReuseAlertEmail(IStringLocalizer<AccountEmailTexts> texts) : IEmailComposer
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public EmailKind Kind => EmailKind.TokenReuseAlert;

    public Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.Deserialize<TokenReuseAlertPayload>(email.Payload!, JsonSerializerOptions.Web)!;
        var device = string.IsNullOrWhiteSpace(payload.Device) ? texts["unknown_device"] : payload.Device;
        var at = payload.At.ToOffset(VietnamOffset).ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);

        return Task.FromResult(new EmailContent(
            texts["token_reuse_alert.subject"],
            [
                texts["token_reuse_alert.what", device, at],
                texts["token_reuse_alert.why"],
                texts["token_reuse_alert.todo"],
            ]));
    }
}
