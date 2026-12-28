using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace LearnOps.Api.Modules.Ai;

public sealed record AiQuestionItem(string Question, string Answer, string Citation);

public sealed record AiTokenUsage(int InputTokens, int OutputTokens, int TotalTokens);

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
        string? byokKey,
        CancellationToken cancellationToken = default);

    Task<HttpResponseMessage> OpenChatStreamAsync(
        string message,
        string? contextText,
        string mode,
        string? correlationId,
        string? byokKey,
        CancellationToken cancellationToken = default);
}

public sealed class HttpAiServiceClient(HttpClient httpClient, AiOptions options) : IAiServiceClient
{
    private const string InternalKeyHeader = "X-LearnOps-Internal-Key";
    private const string CorrelationIdHeader = "X-Correlation-Id";
    private const string ByokHeader = "X-LearnOps-Byok-Key";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<AiQuizResult> GenerateQuizAsync(
        string noteText,
        int questionCount,
        string? correlationId,
        string? byokKey,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        using var req = CreateRequest(HttpMethod.Post, "/ai/quiz/generate", correlationId, byokKey);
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

            var payload = await res.Content.ReadFromJsonAsync<UpstreamQuizResponse>(JsonOptions, cancellationToken)
                ?? throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "Invalid AI response.");

            return new AiQuizResult(
                [.. payload.Questions.Select(q => new AiQuestionItem(q.Question, q.Answer, q.Citation))],
                new AiTokenUsage(payload.Usage.InputTokens, payload.Usage.OutputTokens, payload.Usage.TotalTokens),
                payload.Model);
        }
    }

    public async Task<HttpResponseMessage> OpenChatStreamAsync(
        string message,
        string? contextText,
        string mode,
        string? correlationId,
        string? byokKey,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        var req = CreateRequest(HttpMethod.Post, "/ai/chat/stream", correlationId, byokKey);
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

    private HttpRequestMessage CreateRequest(HttpMethod method, string path, string? correlationId, string? byokKey)
    {
        var req = new HttpRequestMessage(method, $"{options.ServiceUrl}{path}");
        req.Headers.TryAddWithoutValidation(InternalKeyHeader, options.InternalApiKey);
        if (!string.IsNullOrWhiteSpace(correlationId))
        {
            req.Headers.TryAddWithoutValidation(CorrelationIdHeader, correlationId);
        }

        if (!string.IsNullOrWhiteSpace(byokKey))
        {
            req.Headers.TryAddWithoutValidation(ByokHeader, byokKey.Trim());
        }

        return req;
    }

    private sealed record UpstreamQuizResponse(
        IReadOnlyList<UpstreamQuestion> Questions,
        UpstreamUsage Usage,
        string Model);

    private sealed record UpstreamQuestion(string Question, string Answer, string Citation);

    private sealed record UpstreamUsage(int InputTokens, int OutputTokens, int TotalTokens);
}
