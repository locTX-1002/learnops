using System.Globalization;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Ai;

public static class AiEndpoints
{
    private const string CorrelationHeader = "X-Correlation-Id";
    private const int MaxMessageLength = 4_000;
    private const int MaxContextLength = 24_000;

    public static void MapAiEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/ai/status", async (
            AiQuizService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var status = await service.GetStatusAsync(userId, AiRegionPolicy.IsBlocked(http.Request), cancellationToken);
            return status is null ? ApiProblemWriter.ToResult(ApiError.Unauthenticated) : Results.Ok(status);
        })
        .Describe(ApiGroup.Ai, "GetAiStatus", "Xem trạng thái đồng ý, bật/tắt, khu vực và hạn mức AI hôm nay.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/ai/settings", async (
            UpdateAiSettingsRequest request,
            AiQuizService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            if (request.AcceptConsent is null && request.Enabled is null)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["ai"] = ["Cần truyền acceptConsent hoặc enabled."] });
            }

            var updated = await service.UpdateSettingsAsync(userId, request, cancellationToken);
            return updated ? Results.NoContent() : ApiProblemWriter.ToResult(ApiError.Unauthenticated);
        })
        .Describe(ApiGroup.Ai, "UpdateAiSettings", "Lưu đồng ý dữ liệu AI hoặc bật/tắt tính năng AI.")
        .RequireAuthorization();

        endpoints.MapGet("/api/notes/{id:guid}/ai-questions", async (
            Guid id,
            AiQuizService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var sets = await service.ListForNoteAsync(userId, id, cancellationToken);
            return sets is null
                ? ApiProblemWriter.ToResult(ApiError.NotFound)
                : Results.Ok(new { items = sets });
        })
        .Describe(ApiGroup.Ai, "ListNoteAiQuestions", "Lấy các bộ câu hỏi ôn tập AI đã sinh cho ghi chú.")
        .RequireAuthorization();

        endpoints.MapPost("/api/notes/{id:guid}/ai-questions", async (
            Guid id,
            AiQuizService service,
            HttpContext http) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var correlationId = http.Request.Headers[CorrelationHeader].FirstOrDefault();
            // Người dùng rời trang thì vẫn sinh xong và lưu (FR-08), nên không dùng token hủy của request.
            var outcome = await service.GenerateForNoteAsync(
                userId, id, AiRegionPolicy.IsBlocked(http.Request), correlationId, CancellationToken.None);

            if (outcome.Error is { } error)
            {
                if (outcome.RetryAfterSeconds is { } retry)
                {
                    http.Response.Headers.RetryAfter = retry.ToString(CultureInfo.InvariantCulture);
                }

                return ApiProblemWriter.ToResult(error, reason: outcome.Reason, retryAfterSeconds: outcome.RetryAfterSeconds);
            }

            return Results.Ok(outcome.Set);
        })
        .Describe(ApiGroup.Ai, "GenerateNoteAiQuestions", "Sinh bộ câu hỏi ôn tập kèm đáp án và căn cứ từ ghi chú.")
        .RequireAuthorization();

        endpoints.MapPost("/api/ai/chat/stream", async (
            AiChatRequest request,
            LearnOpsDbContext db,
            AiQuotaService quota,
            IAiServiceClient client,
            AiOptions options,
            TimeProvider time,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.Unauthenticated);
                return;
            }

            if (AiRegionPolicy.IsBlocked(http.Request))
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.AiRegionBlocked);
                return;
            }

            var user = await db.Users.AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => new { u.AiConsentAt, u.AiEnabled })
                .FirstOrDefaultAsync(cancellationToken);
            if (user is null)
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.Unauthenticated);
                return;
            }

            if (user.AiConsentAt is null)
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.AiConsentRequired);
                return;
            }

            if (!user.AiEnabled)
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.AiDisabled);
                return;
            }

            var pausedUntil = await quota.GetPausedUntilAsync(cancellationToken);
            if (pausedUntil is not null)
            {
                var retry = Math.Max(1, (int)Math.Ceiling((pausedUntil.Value - time.GetUtcNow()).TotalSeconds));
                http.Response.Headers.RetryAfter = retry.ToString(CultureInfo.InvariantCulture);
                await ApiProblemWriter.WriteAsync(http, ApiError.AiPaused, reason: pausedUntil.Value.ToString("O"), retryAfterSeconds: retry);
                return;
            }

            var message = (request.Message ?? "").Trim();
            if (message.Length == 0 || message.Length > MaxMessageLength || (request.ContextText?.Length ?? 0) > MaxContextLength)
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.ValidationFailed);
                return;
            }

            var mode = request.Mode is "socratic" or "debug" or "explain" ? request.Mode : "explain";
            var estimatedInput = AiQuotaService.EstimateTokens(message + (request.ContextText ?? ""));
            var usedToday = await quota.GetTokensUsedTodayAsync(userId, cancellationToken);
            if (usedToday + estimatedInput > options.DailyTokenLimit)
            {
                await ApiProblemWriter.WriteAsync(http, ApiError.AiQuotaExceeded);
                return;
            }

            HttpResponseMessage upstream;
            try
            {
                upstream = await client.OpenChatStreamAsync(
                    message,
                    request.ContextText,
                    mode,
                    http.Request.Headers[CorrelationHeader].FirstOrDefault(),
                    cancellationToken);
            }
            catch (AiUpstreamException ex)
            {
                if (ex.IsRateLimited)
                {
                    var until = await quota.TripGlobalPauseAsync(CancellationToken.None);
                    var retry = Math.Max(1, (int)Math.Ceiling((until - time.GetUtcNow()).TotalSeconds));
                    http.Response.Headers.RetryAfter = retry.ToString(CultureInfo.InvariantCulture);
                    await ApiProblemWriter.WriteAsync(http, ApiError.AiPaused, reason: until.ToString("O"), retryAfterSeconds: retry);
                    return;
                }

                await ApiProblemWriter.WriteAsync(http, ApiError.AiUnavailable);
                return;
            }

            using (upstream)
            {
                http.Response.StatusCode = StatusCodes.Status200OK;
                http.Response.ContentType = "text/event-stream; charset=utf-8";
                http.Response.Headers.CacheControl = "no-cache, no-transform";
                http.Response.Headers["X-Accel-Buffering"] = "no";

                await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
                var relay = new AiChatRelay();
                try
                {
                    await relay.CopyAsync(stream, http.Response.Body, cancellationToken);
                }
                finally
                {
                    // Bấm Dừng hay đóng tab giữa chừng vẫn trừ phần đã sinh.
                    if (relay.TokensToCharge(estimatedInput) is var tokens and > 0)
                    {
                        await quota.RecordUsageAsync(userId, tokens, CancellationToken.None);
                    }

                    if (relay.RateLimited)
                    {
                        await quota.TripGlobalPauseAsync(CancellationToken.None);
                    }
                }
            }
        })
        .Describe(ApiGroup.Ai, "StreamAiChat", "Trò chuyện học tập dạng SSE stream qua dịch vụ AI stateless.")
        .RequireAuthorization();
    }
}
