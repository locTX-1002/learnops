using System.Net;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Platform.Turnstile;

/// <summary>
/// Gọi Cloudflare Turnstile siteverify (BR-46). Lỗi mạng, IO, quá 3 giây, HTTP khác 200, JSON hỏng hoặc lỗi phía Cloudflare
/// trả Unavailable để không chặn người dùng khi dịch vụ ngoài trục trặc (fail open). Không ghi token, secret hay IP vào log (NFR-07).
/// </summary>
public sealed class TurnstileVerifier(
    HttpClient httpClient,
    IOptions<TurnstileOptions> options,
    ILogger<TurnstileVerifier> logger) : ITurnstileVerifier
{
    public async Task<TurnstileResult> VerifyAsync(
        string? token, IPAddress? remoteIp, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > TurnstileOptions.MaxTokenLength)
        {
            return TurnstileResult.Failed;
        }

        var form = new List<KeyValuePair<string, string>>(3)
        {
            new("secret", options.Value.SecretKey ?? ""),
            new("response", token),
        };
        if (remoteIp is not null)
        {
            form.Add(new("remoteip", remoteIp.ToString()));
        }

        using var content = new FormUrlEncodedContent(form);
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeoutCts.CancelAfter(TurnstileOptions.Timeout);

        try
        {
            using var response = await httpClient.PostAsync(TurnstileOptions.VerifyUri, content, timeoutCts.Token);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                logger.LogWarning("Turnstile trả mã HTTP {StatusCode}, tạm cho qua", (int)response.StatusCode);
                return TurnstileResult.Unavailable;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeoutCts.Token);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: timeoutCts.Token);
            if (!doc.RootElement.TryGetProperty("success", out var success)
                || success.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                logger.LogWarning("Turnstile thiếu trường success hợp lệ, tạm cho qua");
                return TurnstileResult.Unavailable;
            }

            if (success.GetBoolean())
            {
                return TurnstileResult.Passed;
            }

            return ClassifyFailure(doc.RootElement);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Turnstile quá thời gian chờ, tạm cho qua");
            return TurnstileResult.Unavailable;
        }
        catch (HttpRequestException)
        {
            logger.LogWarning("Turnstile lỗi mạng, tạm cho qua");
            return TurnstileResult.Unavailable;
        }
        catch (IOException)
        {
            logger.LogWarning("Turnstile lỗi đọc phản hồi, tạm cho qua");
            return TurnstileResult.Unavailable;
        }
        catch (JsonException)
        {
            logger.LogWarning("Turnstile trả JSON không hợp lệ, tạm cho qua");
            return TurnstileResult.Unavailable;
        }
    }

    private TurnstileResult ClassifyFailure(JsonElement root)
    {
        if (!root.TryGetProperty("error-codes", out var errorCodes) || errorCodes.ValueKind != JsonValueKind.Array)
        {
            return TurnstileResult.Failed;
        }

        var hasConfigError = false;
        var hasInternalError = false;
        foreach (var item in errorCodes.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.String)
            {
                continue;
            }

            var code = item.GetString();
            if (code is "missing-input-secret" or "invalid-input-secret")
            {
                hasConfigError = true;
            }
            else if (code == "internal-error")
            {
                hasInternalError = true;
            }
        }

        if (hasConfigError)
        {
            logger.LogError("Turnstile lỗi cấu hình khóa bí mật, tạm cho qua");
            return TurnstileResult.Unavailable;
        }

        if (hasInternalError)
        {
            logger.LogWarning("Turnstile báo internal-error từ Cloudflare, tạm cho qua");
            return TurnstileResult.Unavailable;
        }

        return TurnstileResult.Failed;
    }
}
