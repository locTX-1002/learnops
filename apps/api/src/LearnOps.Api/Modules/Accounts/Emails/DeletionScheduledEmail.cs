using System.Globalization;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.Emails;

/// <summary>Dữ liệu ghi vào hàng đợi email khi người dùng yêu cầu xóa tài khoản (FR-09).</summary>
public sealed record DeletionScheduledPayload(DateTimeOffset DeletionDueAt);

public sealed class DeletionScheduledEmail(IStringLocalizer<AccountEmailTexts> texts) : IEmailComposer
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public EmailKind Kind => EmailKind.DeletionScheduled;

    public Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.Deserialize<DeletionScheduledPayload>(email.Payload!, JsonSerializerOptions.Web)!;
        var dueAt = payload.DeletionDueAt.ToOffset(VietnamOffset).ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);

        return Task.FromResult(new EmailContent(
            texts["deletion_scheduled.subject"],
            [
                texts["deletion_scheduled.what", dueAt],
                texts["deletion_scheduled.cancel"],
                texts["deletion_scheduled.backup"],
            ]));
    }
}
