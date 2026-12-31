using System.Buffers.Text;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.Extensions.Options;
using MimeKit;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>
/// Gửi qua Gmail API bằng HTTPS, dùng khi chưa có tên miền riêng (ADR-0007). Quyền xin chỉ là gmail.send: gửi được, không đọc được hộp thư.
/// Gmail không có khóa chống gửi trùng; lần gửi lại luôn cùng nội dung nên người dùng cùng lắm nhận hai thư giống hệt (ADR-0008).
/// </summary>
public sealed class GmailEmailSender(HttpClient http, IOptions<EmailOptions> options, TimeProvider time) : IEmailSender, IDisposable
{
    public static readonly Uri TokenEndpoint = new("https://oauth2.googleapis.com/token");
    public static readonly Uri SendEndpoint = new("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");

    // Bỏ token sớm một phút để nó không hết hạn giữa đường.
    private static readonly TimeSpan ExpiryMargin = TimeSpan.FromMinutes(1);

    private readonly SemaphoreSlim tokenLock = new(1, 1);
    private AccessToken? cached;

    public async Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
    {
        var raw = Encode(message);
        var token = await GetTokenAsync(rejected: null, cancellationToken);
        var response = await PostAsync(raw, token, cancellationToken);
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            // Token còn hạn mà bị từ chối thì chắc chắn thư chưa gửi: lấy token mới rồi thử đúng một lần nữa.
            response.Dispose();
            token = await GetTokenAsync(rejected: token, cancellationToken);
            response = await PostAsync(raw, token, cancellationToken);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                throw await ReadErrorAsync(response, cancellationToken);
            }
        }
    }

    public void Dispose()
    {
        tokenLock.Dispose();
        http.Dispose();
    }

    private string Encode(EmailMessage message)
    {
        using var mail = new MimeMessage
        {
            Subject = message.Subject,
            Body = new BodyBuilder { TextBody = message.Text, HtmlBody = message.Html }.ToMessageBody(),
        };
        mail.From.Add(MailboxAddress.Parse(options.Value.From));
        mail.To.Add(new MailboxAddress(null, message.To));
        using var buffer = new MemoryStream();
        mail.WriteTo(buffer, CancellationToken.None);
        return Base64Url.EncodeToString(buffer.ToArray());
    }

    private async Task<HttpResponseMessage> PostAsync(string raw, string token, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, SendEndpoint) { Content = JsonContent.Create(new { raw }) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await http.SendAsync(request, cancellationToken);
    }

    private async Task<string> GetTokenAsync(string? rejected, CancellationToken cancellationToken)
    {
        await tokenLock.WaitAsync(cancellationToken);
        try
        {
            if (cached is { } current && current.Value != rejected && time.GetUtcNow() < current.ExpiresAt)
            {
                return current.Value;
            }

            using var request = new HttpRequestMessage(HttpMethod.Post, TokenEndpoint)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "refresh_token",
                    ["client_id"] = options.Value.GmailClientId,
                    ["client_secret"] = options.Value.GmailClientSecret,
                    ["refresh_token"] = options.Value.GmailRefreshToken,
                }),
            };
            using var response = await http.SendAsync(request, cancellationToken);
            using var body = await ReadJsonAsync(response, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                var code = CleanCode(Find(body, "error"));
                // invalid_grant: quyền gửi đã hết hạn hoặc bị thu hồi, phải cấp quyền lại bằng tay.
                throw new EmailSendException(
                    $"gmail token {(int)response.StatusCode} {code}".TrimEnd(),
                    accessDenied: code is "invalid_grant" or "invalid_client" or "unauthorized_client");
            }

            if (Find(body, "access_token") is not { ValueKind: JsonValueKind.String } value
                || Find(body, "expires_in") is not { ValueKind: JsonValueKind.Number } seconds)
            {
                throw new EmailSendException("gmail token invalid response");
            }

            cached = new AccessToken(value.GetString()!, time.GetUtcNow().AddSeconds(seconds.GetInt32()) - ExpiryMargin);
            return cached.Value;
        }
        finally
        {
            tokenLock.Release();
        }
    }

    /// <summary>Chỉ lấy mã lỗi; phần message của Google có thể chứa địa chỉ email (NFR-07).</summary>
    private static async Task<EmailSendException> ReadErrorAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        using var body = await ReadJsonAsync(response, cancellationToken);
        var reason = "";
        if (Find(body, "error") is { ValueKind: JsonValueKind.Object } error
            && error.TryGetProperty("errors", out var errors)
            && errors.ValueKind == JsonValueKind.Array
            && errors.GetArrayLength() > 0
            && errors[0].ValueKind == JsonValueKind.Object
            && errors[0].TryGetProperty("reason", out var first))
        {
            reason = CleanCode(first);
        }

        var tooFast = reason is "rateLimitExceeded" or "userRateLimitExceeded";
        var quota = reason is "dailyLimitExceeded" or "quotaExceeded";
        return new EmailSendException(
            $"gmail {(int)response.StatusCode} {reason}".TrimEnd(),
            quotaExceeded: quota,
            accessDenied: response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden && !tooFast && !quota);
    }

    private static async Task<JsonDocument?> ReadJsonAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            return JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static JsonElement? Find(JsonDocument? body, string name) =>
        body is { RootElement.ValueKind: JsonValueKind.Object } && body.RootElement.TryGetProperty(name, out var value) ? value : null;

    private static string CleanCode(JsonElement? value)
    {
        var code = value is { ValueKind: JsonValueKind.String } text ? text.GetString()! : "";
        return code.Length <= 50 && code.All(c => char.IsAsciiLetter(c) || c == '_') ? code : "";
    }

    private sealed record AccessToken(string Value, DateTimeOffset ExpiresAt);
}
