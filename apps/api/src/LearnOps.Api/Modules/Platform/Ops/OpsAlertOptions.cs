using System.Globalization;
using Microsoft.Extensions.Options;
using MimeKit;

namespace LearnOps.Api.Modules.Platform.Ops;

public sealed class OpsAlertOptions
{
    public const string RecipientName = "OPS_ALERT_EMAIL";
    public const string DatabaseLimitName = "OPS_DATABASE_LIMIT_BYTES";

    public string Recipient { get; set; } = "";

    public long DatabaseLimitBytes { get; set; }

    public void Read(IConfiguration configuration)
    {
        Recipient = (configuration[RecipientName] ?? "").Trim();
        var limit = configuration[DatabaseLimitName];
        DatabaseLimitBytes = string.IsNullOrWhiteSpace(limit) ? OpsAlertPolicy.DefaultDatabaseLimitBytes
            : long.TryParse(limit, NumberStyles.None, CultureInfo.InvariantCulture, out var bytes) ? bytes : 0;
    }

    /// <summary>Trả tên biến sai, không kèm giá trị vì đó là địa chỉ email (NFR-07).</summary>
    public string? FindError() =>
        !Recipient.Contains('@', StringComparison.Ordinal) || !MailboxAddress.TryParse(Recipient, out _)
            ? $"{RecipientName} phải là một địa chỉ email (xem .env.example)."
            : DatabaseLimitBytes <= 0 ? $"{DatabaseLimitName} phải là số byte lớn hơn 0." : null;
}

public sealed class OpsAlertOptionsValidator : IValidateOptions<OpsAlertOptions>
{
    public ValidateOptionsResult Validate(string? name, OpsAlertOptions options) =>
        options.FindError() is { } error ? ValidateOptionsResult.Fail(error) : ValidateOptionsResult.Success;
}
