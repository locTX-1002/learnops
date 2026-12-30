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

        endpoints.MapPost("/api/ai/roadmap/from-text", async (
            AiRoadmapFromTextRequest request,
            LearnOpsDbContext db,
            AiQuotaService quota,
            IAiServiceClient client,
            AiOptions options,
            TimeProvider time,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (await CheckAiAccessAsync(db, quota, time, http, cancellationToken) is not { } userId)
            {
                return Results.Empty;
            }

            var text = (request.Text ?? "").Trim();
            if (text.Length < 100 || text.Length > 80_000)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["text"] = ["Nội dung tài liệu cần từ 100 đến 80.000 ký tự."] });
            }

            if (request.TargetWeeks is < 1 or > 12)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["targetWeeks"] = ["Số tuần phải nằm trong khoảng 1–12."] });
            }

            var goalNote = string.IsNullOrWhiteSpace(request.GoalNote) ? null : request.GoalNote.Trim();
            if (goalNote is { Length: > 300 })
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["goalNote"] = ["Ghi chú mục tiêu tối đa 300 ký tự."] });
            }

            var estimatedInput = AiQuotaService.EstimateTokens(text);
            var usedToday = await quota.GetTokensUsedTodayAsync(userId, cancellationToken);
            if (usedToday + estimatedInput > options.DailyTokenLimit)
            {
                return ApiProblemWriter.ToResult(ApiError.AiQuotaExceeded);
            }

            var locale = request.Locale == "en" ? "en" : "vi";
            try
            {
                var draft = await client.GenerateRoadmapFromTextAsync(
                    text,
                    request.TargetWeeks,
                    locale,
                    goalNote,
                    http.Request.Headers[CorrelationHeader].FirstOrDefault(),
                    cancellationToken);

                await quota.RecordUsageAsync(userId, Math.Max(estimatedInput, draft.Usage.TotalTokens), CancellationToken.None);
                return Results.Ok(draft);
            }
            catch (AiUpstreamException ex)
            {
                return await HandleRoadmapUpstreamErrorAsync(ex, quota, time, http);
            }
        })
        .Describe(ApiGroup.Ai, "GenerateRoadmapFromText", "Tạo bản nháp lộ trình học từ văn bản giáo trình (không tự lưu DB).")
        .RequireAuthorization();

        endpoints.MapPost("/api/ai/roadmap/from-pdf", async (
            HttpRequest req,
            LearnOpsDbContext db,
            AiQuotaService quota,
            IAiServiceClient client,
            AiOptions options,
            TimeProvider time,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            const int maxPdfBytes = 15 * 1024 * 1024;
            const int minPdfEstimateTokens = 2_000;

            if (await CheckAiAccessAsync(db, quota, time, http, cancellationToken) is not { } userId)
            {
                return Results.Empty;
            }

            if (!req.HasFormContentType)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["file"] = ["Cần tải lên file PDF theo định dạng multipart/form-data."] });
            }

            var form = await req.ReadFormAsync(cancellationToken);
            var file = form.Files.GetFile("file");
            if (file is null || file.Length == 0)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["file"] = ["Chưa chọn file PDF hoặc file rỗng."] });
            }

            if (file.Length > maxPdfBytes)
            {
                return Results.Problem(
                    statusCode: StatusCodes.Status413PayloadTooLarge,
                    title: "Payload too large",
                    detail: "File PDF vượt quá giới hạn 15 MB.",
                    extensions: new Dictionary<string, object?> { ["code"] = "pdf_too_large" });
            }

            int? targetWeeks = null;
            if (form.TryGetValue("targetWeeks", out var rawWeeks) && !string.IsNullOrWhiteSpace(rawWeeks))
            {
                if (!int.TryParse(rawWeeks, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsedWeeks)
                    || parsedWeeks is < 1 or > 12)
                {
                    return ApiProblemWriter.ToValidationResult(
                        new Dictionary<string, string[]> { ["targetWeeks"] = ["Số tuần phải nằm trong khoảng 1–12."] });
                }

                targetWeeks = parsedWeeks;
            }

            var locale = form.TryGetValue("locale", out var rawLocale) && rawLocale == "en" ? "en" : "vi";
            var goalNote = form.TryGetValue("goalNote", out var rawGoal) && !string.IsNullOrWhiteSpace(rawGoal)
                ? rawGoal.ToString().Trim()
                : null;
            if (goalNote is { Length: > 300 })
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["goalNote"] = ["Ghi chú mục tiêu tối đa 300 ký tự."] });
            }

            var usedToday = await quota.GetTokensUsedTodayAsync(userId, cancellationToken);
            if (usedToday + minPdfEstimateTokens > options.DailyTokenLimit)
            {
                return ApiProblemWriter.ToResult(ApiError.AiQuotaExceeded);
            }

            byte[] pdfBytes;
            using (var ms = new MemoryStream((int)Math.Min(file.Length, maxPdfBytes)))
            {
                await using var stream = file.OpenReadStream();
                await stream.CopyToAsync(ms, cancellationToken);
                if (ms.Length > maxPdfBytes)
                {
                    return Results.Problem(
                        statusCode: StatusCodes.Status413PayloadTooLarge,
                        title: "Payload too large",
                        detail: "File PDF vượt quá giới hạn 15 MB.",
                        extensions: new Dictionary<string, object?> { ["code"] = "pdf_too_large" });
                }

                pdfBytes = ms.ToArray();
            }

            if (pdfBytes.Length < 5
                || pdfBytes[0] != (byte)'%'
                || pdfBytes[1] != (byte)'P'
                || pdfBytes[2] != (byte)'D'
                || pdfBytes[3] != (byte)'F'
                || pdfBytes[4] != (byte)'-')
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["file"] = ["File tải lên không phải định dạng PDF hợp lệ."] });
            }

            try
            {
                var draft = await client.GenerateRoadmapFromPdfAsync(
                    pdfBytes,
                    file.FileName,
                    targetWeeks,
                    locale,
                    goalNote,
                    http.Request.Headers[CorrelationHeader].FirstOrDefault(),
                    cancellationToken);

                await quota.RecordUsageAsync(userId, Math.Max(minPdfEstimateTokens, draft.Usage.TotalTokens), CancellationToken.None);
                return Results.Ok(draft);
            }
            catch (AiUpstreamException ex)
            {
                return await HandleRoadmapUpstreamErrorAsync(ex, quota, time, http);
            }
        })
        .DisableAntiforgery()
        .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(16 * 1024 * 1024))
        .Describe(ApiGroup.Ai, "GenerateRoadmapFromPdf", "Tạo bản nháp lộ trình học từ file PDF ≤ 15 MB (không lưu file gốc, không tự ghi DB).")
        .RequireAuthorization();
    }

    private static async Task<Guid?> CheckAiAccessAsync(
        LearnOpsDbContext db,
        AiQuotaService quota,
        TimeProvider time,
        HttpContext http,
        CancellationToken cancellationToken)
    {
        if (!http.User.TryGetUserId(out var userId))
        {
            await ApiProblemWriter.WriteAsync(http, ApiError.Unauthenticated);
            return null;
        }

        if (AiRegionPolicy.IsBlocked(http.Request))
        {
            await ApiProblemWriter.WriteAsync(http, ApiError.AiRegionBlocked);
            return null;
        }

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.AiConsentAt, u.AiEnabled })
            .FirstOrDefaultAsync(cancellationToken);
        if (user is null)
        {
            await ApiProblemWriter.WriteAsync(http, ApiError.Unauthenticated);
            return null;
        }

        if (user.AiConsentAt is null)
        {
            await ApiProblemWriter.WriteAsync(http, ApiError.AiConsentRequired);
            return null;
        }

        if (!user.AiEnabled)
        {
            await ApiProblemWriter.WriteAsync(http, ApiError.AiDisabled);
            return null;
        }

        var pausedUntil = await quota.GetPausedUntilAsync(cancellationToken);
        if (pausedUntil is not null)
        {
            var retry = Math.Max(1, (int)Math.Ceiling((pausedUntil.Value - time.GetUtcNow()).TotalSeconds));
            http.Response.Headers.RetryAfter = retry.ToString(CultureInfo.InvariantCulture);
            await ApiProblemWriter.WriteAsync(http, ApiError.AiPaused, reason: pausedUntil.Value.ToString("O"), retryAfterSeconds: retry);
            return null;
        }

        return userId;
    }

    private static async Task<IResult> HandleRoadmapUpstreamErrorAsync(
        AiUpstreamException ex,
        AiQuotaService quota,
        TimeProvider time,
        HttpContext http)
    {
        if (ex.IsRateLimited)
        {
            var until = await quota.TripGlobalPauseAsync(CancellationToken.None);
            var retry = Math.Max(1, (int)Math.Ceiling((until - time.GetUtcNow()).TotalSeconds));
            http.Response.Headers.RetryAfter = retry.ToString(CultureInfo.InvariantCulture);
            return ApiProblemWriter.ToResult(ApiError.AiPaused, reason: until.ToString("O"), retryAfterSeconds: retry);
        }

        if (ex.StatusCode is System.Net.HttpStatusCode.UnprocessableEntity or System.Net.HttpStatusCode.BadRequest)
        {
            return ApiProblemWriter.ToValidationResult(
                new Dictionary<string, string[]> { ["file"] = [ex.Message] });
        }

        return ApiProblemWriter.ToResult(ApiError.AiUnavailable);
    }
}

public sealed record AiRoadmapFromTextRequest(
    string? Text,
    int? TargetWeeks,
    string? Locale,
    string? GoalNote);
