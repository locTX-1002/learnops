using MailKit;
using MailKit.Net.Smtp;
using Microsoft.Extensions.Options;
using MimeKit;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Chỉ dùng khi dev (Mailpit hoặc Gmail): Render gói free chặn cổng SMTP (ADR-0007).</summary>
public sealed class SmtpEmailSender(IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        using var mail = new MimeMessage
        {
            Subject = message.Subject,
            Body = new BodyBuilder { TextBody = message.Text, HtmlBody = message.Html }.ToMessageBody(),
        };
        mail.From.Add(MailboxAddress.Parse(settings.From));
        mail.To.Add(new MailboxAddress(null, message.To));

        try
        {
            using var client = new SmtpClient();
            await client.ConnectAsync(settings.SmtpHost, settings.SmtpPort, settings.SmtpSocketOptions, cancellationToken);
            if (settings.SmtpUsername.Length > 0)
            {
                await client.AuthenticateAsync(settings.SmtpUsername, settings.SmtpPassword, cancellationToken);
            }

            await client.SendAsync(mail, cancellationToken);
            await QuitQuietlyAsync(client);
        }
        catch (SmtpCommandException error)
        {
            throw new EmailSendException($"smtp {(int)error.StatusCode}");
        }
        catch (ProtocolException)
        {
            throw new EmailSendException("smtp protocol error");
        }
    }

    // Thư đã gửi xong; lỗi ở bước QUIT không được làm bên gọi tưởng gửi lỗi rồi gửi lại (SMTP không chống gửi trùng).
    private static async Task QuitQuietlyAsync(SmtpClient client)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            await client.DisconnectAsync(quit: true, timeout.Token);
        }
        catch (Exception error) when (error is IOException or OperationCanceledException or ProtocolException or SmtpCommandException)
        {
            // Bỏ qua: máy chủ đã nhận thư.
        }
    }
}
