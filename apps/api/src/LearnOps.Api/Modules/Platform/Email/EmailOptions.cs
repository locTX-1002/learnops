using System.Security.Cryptography;
using MailKit.Security;
using MimeKit;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Đọc các biến EMAIL_*, SMTP_*, GMAIL_*, RESEND_API_KEY trong .env.example.</summary>
public sealed class EmailOptions
{
    public const string Smtp = "smtp";
    public const string Resend = "resend";
    public const string Gmail = "gmail";
    public const string ContentKeyName = "EMAIL_CONTENT_KEY";
    public const int ContentKeyLength = 32;

    public string Provider { get; set; } = "";

    public string From { get; set; } = "";

    public string ResendApiKey { get; set; } = "";

    public string GmailClientId { get; set; } = "";

    public string GmailClientSecret { get; set; } = "";

    public string GmailRefreshToken { get; set; } = "";

    public string SmtpHost { get; set; } = "";

    public int SmtpPort { get; set; }

    public string SmtpSecurity { get; set; } = "";

    public string SmtpUsername { get; set; } = "";

    public string SmtpPassword { get; set; } = "";

    public string ContentKey { get; set; } = "";

    /// <summary>Giải mã khóa AES-256-GCM 32 byte; chỉ gọi sau khi validator đã chạy lúc khởi động.</summary>
    public byte[] GetContentKeyBytes()
    {
        var bytes = Convert.FromBase64String(ContentKey.Trim());
        if (bytes.Length != ContentKeyLength)
        {
            throw new InvalidOperationException($"{ContentKeyName} phải giải mã ra đúng {ContentKeyLength} byte.");
        }

        return bytes;
    }

    public SecureSocketOptions SmtpSocketOptions => SmtpSecurity switch
    {
        "none" => SecureSocketOptions.None,
        "starttls" => SecureSocketOptions.StartTls,
        "ssl" => SecureSocketOptions.SslOnConnect,
        _ => throw new InvalidOperationException("SMTP_SECURITY phải là none, starttls hoặc ssl."),
    };

    /// <summary>Trả lỗi cấu hình đầu tiên, hoặc null nếu đúng.</summary>
    public string? FindError()
    {
        if (!MailboxAddress.TryParse(From, out _))
        {
            return "EMAIL_FROM phải có dạng \"Tên <dia-chi@ten-mien>\".";
        }

        var providerError = Provider switch
        {
            Resend when ResendApiKey.Length == 0 => "Thiếu RESEND_API_KEY khi EMAIL_PROVIDER=resend.",
            Resend => null,
            Gmail when GmailClientId.Length == 0 || GmailClientSecret.Length == 0 || GmailRefreshToken.Length == 0 =>
                "Thiếu GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET hoặc GMAIL_REFRESH_TOKEN khi EMAIL_PROVIDER=gmail.",
            Gmail => null,
            Smtp when SmtpHost.Length == 0 || SmtpPort is < 1 or > 65535 => "SMTP_HOST hoặc SMTP_PORT chưa đúng.",
            Smtp when SmtpSecurity is not ("none" or "starttls" or "ssl") => "SMTP_SECURITY phải là none, starttls hoặc ssl.",
            Smtp when SmtpSecurity == "none" && SmtpUsername.Length > 0 => "SMTP_SECURITY=none sẽ gửi mật khẩu SMTP không mã hóa; dùng starttls hoặc ssl.",
            Smtp => null,
            _ => "EMAIL_PROVIDER phải là smtp, resend hoặc gmail.",
        };
        if (providerError is not null)
        {
            return providerError;
        }

        if (string.IsNullOrWhiteSpace(ContentKey))
        {
            return $"Thiếu {ContentKeyName} (khóa AES-256-GCM base64 đúng {ContentKeyLength} byte; xem .env.example).";
        }

        var trimmed = ContentKey.Trim();
        var buffer = new byte[trimmed.Length];
        try
        {
            if (!Convert.TryFromBase64String(trimmed, buffer, out var length))
            {
                return $"{ContentKeyName} phải là chuỗi base64 hợp lệ.";
            }

            return length != ContentKeyLength
                ? $"{ContentKeyName} phải giải mã ra đúng {ContentKeyLength} byte."
                : null;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(buffer);
        }
    }
}
