using System.Net;
using System.Net.Http.Headers;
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

public sealed record AiRoadmapDraftItem(
    string Title,
    string DescriptionMd,
    int? SourcePage,
    int EstimatedMinutes);

public sealed record AiRoadmapDraftWeek(
    int Position,
    string Title,
    IReadOnlyList<AiRoadmapDraftItem> Items);

public sealed record AiRoadmapDraftResult(
    string Title,
    string Summary,
    IReadOnlyList<string> Warnings,
    IReadOnlyList<AiRoadmapDraftWeek> Weeks,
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

    Task<AiRoadmapDraftResult> GenerateRoadmapFromTextAsync(
        string text,
        int? targetWeeks,
        string locale,
        string? goalNote,
        string? correlationId,
        CancellationToken cancellationToken = default);

    Task<AiRoadmapDraftResult> GenerateRoadmapFromPdfAsync(
        byte[] pdfBytes,
        string fileName,
        int? targetWeeks,
        string locale,
        string? goalNote,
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

    public async Task<AiRoadmapDraftResult> GenerateRoadmapFromTextAsync(
        string text,
        int? targetWeeks,
        string locale,
        string? goalNote,
        string? correlationId,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        using var req = CreateRequest(HttpMethod.Post, "/ai/roadmap/from-text", correlationId);
        req.Content = JsonContent.Create(
            new { text, target_weeks = targetWeeks, locale, goal_note = goalNote },
            options: JsonOptions);
        return await SendRoadmapDraftAsync(req, cancellationToken);
    }

    public async Task<AiRoadmapDraftResult> GenerateRoadmapFromPdfAsync(
        byte[] pdfBytes,
        string fileName,
        int? targetWeeks,
        string locale,
        string? goalNote,
        string? correlationId,
        CancellationToken cancellationToken = default)
    {
        if (!options.IsConfigured)
        {
            throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "AI service is not configured.");
        }

        using var req = CreateRequest(HttpMethod.Post, "/ai/roadmap/from-pdf", correlationId);
        using var form = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(pdfBytes);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        var safeFileName = string.IsNullOrWhiteSpace(fileName) ? "document.pdf" : Path.GetFileName(fileName);
        form.Add(fileContent, "file", safeFileName);
        form.Add(new StringContent(locale), "locale");
        if (targetWeeks is { } weeks)
        {
            form.Add(new StringContent(weeks.ToString(System.Globalization.CultureInfo.InvariantCulture)), "target_weeks");
        }

        if (!string.IsNullOrWhiteSpace(goalNote))
        {
            form.Add(new StringContent(goalNote), "goal_note");
        }

        req.Content = form;
        return await SendRoadmapDraftAsync(req, cancellationToken);
    }

    private async Task<AiRoadmapDraftResult> SendRoadmapDraftAsync(
        HttpRequestMessage req,
        CancellationToken cancellationToken)
    {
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
                var code = res.StatusCode == HttpStatusCode.TooManyRequests ? "ai_paused" : "ai_unavailable";
                throw new AiUpstreamException(res.StatusCode, code, "AI roadmap upstream error.");
            }

            UpstreamRoadmapDraftResponse? payload;
            try
            {
                payload = await res.Content.ReadFromJsonAsync<UpstreamRoadmapDraftResponse>(JsonOptions, cancellationToken);
            }
            catch (Exception ex) when (ex is JsonException or HttpRequestException or IOException or TaskCanceledException)
            {
                throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "Invalid AI roadmap response.");
            }

            if (payload is not { Weeks.Count: > 0, Usage: not null, Model: not null, Title: not null, Summary: not null })
            {
                throw new AiUpstreamException(HttpStatusCode.FailedDependency, "ai_unavailable", "Invalid AI roadmap response.");
            }

            return new AiRoadmapDraftResult(
                payload.Title,
                payload.Summary,
                payload.Warnings ?? [],
                [
                    .. payload.Weeks.Select(w => new AiRoadmapDraftWeek(
                        w.Position,
                        w.Title,
                        [
                            .. w.Items.Select(i => new AiRoadmapDraftItem(
                                i.Title,
                                i.DescriptionMd,
                                i.SourcePage,
                                i.EstimatedMinutes))
                        ]))
                ],
                payload.Usage,
                payload.Model);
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

    private sealed record UpstreamRoadmapItem(
        string Title,
        string DescriptionMd,
        int? SourcePage,
        int EstimatedMinutes);

    private sealed record UpstreamRoadmapWeek(
        int Position,
        string Title,
        IReadOnlyList<UpstreamRoadmapItem> Items);

    private sealed record UpstreamRoadmapDraftResponse(
        string? Title,
        string? Summary,
        IReadOnlyList<string>? Warnings,
        IReadOnlyList<UpstreamRoadmapWeek>? Weeks,
        AiTokenUsage? Usage,
        string? Model);
}
