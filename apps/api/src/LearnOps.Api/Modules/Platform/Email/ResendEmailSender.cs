using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Gửi qua HTTPS API của Resend, dùng khi deploy (ADR-0007).</summary>
public sealed class ResendEmailSender(HttpClient http, IOptions<EmailOptions> options) : IEmailSender
{
    public static readonly Uri BaseAddress = new("https://api.resend.com/");

    public async Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "emails")
        {
            Content = JsonContent.Create(new
            {
                from = options.Value.From,
                to = new[] { message.To },
                subject = message.Subject,
                text = message.Text,
                html = message.Html,
            }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.ResendApiKey);
        request.Headers.Add("Idempotency-Key", idempotencyKey);

        using var response = await http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var name = await ReadErrorNameAsync(response, cancellationToken);
            throw new EmailSendException(
                $"resend {(int)response.StatusCode} {name}".TrimEnd(),
                quotaExceeded: name is "daily_quota_exceeded" or "monthly_quota_exceeded",
                accessDenied: response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden);
        }
    }

    /// <summary>Chỉ lấy tên lỗi; phần message có thể chứa địa chỉ email.</summary>
    private static async Task<string> ReadErrorNameAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
            var name = body.RootElement.GetProperty("name").GetString() ?? "";
            return name.Length <= 50 && name.All(c => char.IsAsciiLetterLower(c) || c == '_') ? name : "";
        }
        catch (Exception error) when (error is JsonException or KeyNotFoundException or InvalidOperationException)
        {
            return "";
        }
    }
}
