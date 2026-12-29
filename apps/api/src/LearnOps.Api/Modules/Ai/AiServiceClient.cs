using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace LearnOps.Api.Modules.Ai;

public sealed record AiQuestionItem(string Question, string Answer, string Citation);

/// <summary>Số token nhà cung cấp báo (BR-12). Dịch vụ AI viết bằng Python nên tên trường dạng snake_case.</summary>
public sealed record AiTokenUsage(
    [property: JsonPropertyName("input_tokens")] int InputTokens,
    [property: JsonPropertyName("output_tokens")] int OutputTokens)
{
    [JsonIgnore]
    public int TotalTokens => InputTokens + OutputTokens;
}

public sealed record AiQuizResult(
    IReadOnlyList<AiQuestionItem> Questions,
    AiTokenUsage Usage,
    string Model);

public sealed class AiUpstreamException(HttpStatusCode statusCode, string code, string message) : Exception(message)
{
    public HttpStatusCode StatusCode { get; } = statusCode;

    public string Code { get; } = code;

    public bool IsRateLimited => StatusCode == HttpStatusCode.TooManyRequests;
}

public interface IAiServiceClient
{
    Task<AiQuizResult> GenerateQuizAsync(
        string noteText,
        int questionCount,
        string? correlationId,
        CancellationToken cancellationToken = default);

    Task<HttpResponseMessage> OpenChatStreamAsync(
        string message,
        string? contextText,
        string mode,
        string? correlationId,
        CancellationToken cancellationToken = default);
}

public sealed class HttpAiServiceClient(HttpClient httpClient, AiOptions options) : IAiServiceClient
{
    private const string InternalKeyHeader = "X-LearnOps-Internal-Key";
    private const string CorrelationIdHeader = "X-Correlation-Id";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<AiQuizResult> GenerateQuizAsync(
        string noteText,
        int questionCount,
        string? correlationId,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        using var req = CreateRequest(HttpMethod.Post, "/ai/quiz/generate", correlationId);
        req.Content = JsonContent.Create(new { note_text = noteText, question_count = questionCount }, options: JsonOptions);

        HttpResponseMessage res;
        try
        {
            res = await httpClient.SendAsync(req, cancellationToken);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service unreachable.");
        }

        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                throw new AiUpstreamException(res.StatusCode, res.StatusCode == HttpStatusCode.TooManyRequests ? "ai_paused" : "ai_unavailable", "AI upstream error.");
            }

            UpstreamQuizResponse? payload;
            try
            {
                payload = await res.Content.ReadFromJsonAsync<UpstreamQuizResponse>(JsonOptions, cancellationToken);
            }
            catch (Exception ex) when (ex is JsonException or HttpRequestException or IOException or TaskCanceledException)
            {
                throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "Invalid AI response.");
            }

            if (payload is not { Questions.Count: > 0, Usage: not null, Model: not null })
            {
                throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "Invalid AI response.");
            }

            return new AiQuizResult(
                [.. payload.Questions.Select(q => new AiQuestionItem(q.Question, q.Answer, q.Citation))],
                payload.Usage,
                payload.Model);
        }
    }

    public async Task<HttpResponseMessage> OpenChatStreamAsync(
        string message,
        string? contextText,
        string mode,
        string? correlationId,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        var req = CreateRequest(HttpMethod.Post, "/ai/chat/stream", correlationId);
        req.Content = JsonContent.Create(
            new { message, context_text = contextText, mode },
            options: JsonOptions);

        try
        {
            var res = await httpClient.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!res.IsSuccessStatusCode)
            {
                var status = res.StatusCode;
                res.Dispose();
                throw new AiUpstreamException(status, status == HttpStatusCode.TooManyRequests ? "ai_paused" : "ai_unavailable", "AI upstream stream error.");
            }

            return res;
        }
        catch (AiUpstreamException)
        {
            req.Dispose();
            throw;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            req.Dispose();
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service unreachable.");
        }
    }

    private HttpRequestMessage CreateRequest(HttpMethod method, string path, string? correlationId)
    {
        var req = new HttpRequestMessage(method, $"{options.ServiceUrl}{path}");
        req.Headers.TryAddWithoutValidation(InternalKeyHeader, options.InternalApiKey);
        if (!string.IsNullOrWhiteSpace(correlationId))
        {
            req.Headers.TryAddWithoutValidation(CorrelationIdHeader, correlationId);
        }

        return req;
    }

    private sealed record UpstreamQuizResponse(
        IReadOnlyList<UpstreamQuestion>? Questions,
        AiTokenUsage? Usage,
        string? Model);

    private sealed record UpstreamQuestion(string Question, string Answer, string Citation);
}
