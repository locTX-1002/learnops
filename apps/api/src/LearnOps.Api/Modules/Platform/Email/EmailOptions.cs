using MailKit.Security;
using MimeKit;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Đọc các biến EMAIL_*, SMTP_*, RESEND_API_KEY trong .env.example.</summary>
public sealed class EmailOptions
{
    public const string Smtp = "smtp";
    public const string Resend = "resend";

    public string Provider { get; set; } = "";

    public string From { get; set; } = "";

    public string ResendApiKey { get; set; } = "";

    public string SmtpHost { get; set; } = "";

    public int SmtpPort { get; set; }

    public string SmtpSecurity { get; set; } = "";

    public string SmtpUsername { get; set; } = "";

    public string SmtpPassword { get; set; } = "";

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

        return Provider switch
        {
            Resend when ResendApiKey.Length == 0 => "Thiếu RESEND_API_KEY khi EMAIL_PROVIDER=resend.",
            Resend => null,
            Smtp when SmtpHost.Length == 0 || SmtpPort is < 1 or > 65535 => "SMTP_HOST hoặc SMTP_PORT chưa đúng.",
            Smtp when SmtpSecurity is not ("none" or "starttls" or "ssl") => "SMTP_SECURITY phải là none, starttls hoặc ssl.",
            Smtp when SmtpSecurity == "none" && SmtpUsername.Length > 0 => "SMTP_SECURITY=none sẽ gửi mật khẩu SMTP không mã hóa; dùng starttls hoặc ssl.",
            Smtp => null,
            _ => "EMAIL_PROVIDER phải là smtp hoặc resend.",
        };
    }
}
