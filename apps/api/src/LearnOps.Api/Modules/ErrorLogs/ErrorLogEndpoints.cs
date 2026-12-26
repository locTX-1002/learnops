using System.Globalization;
using System.Security.Claims;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.ErrorLogs;

public static class ErrorLogEndpoints
{
    public static void MapErrorLogEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/error-logs", async (
            ErrorLogService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var query = http.Request.Query;

            var normalizedQ = FullTextSearch.NormalizeQuery(query["q"].FirstOrDefault());
            if (normalizedQ is not null && normalizedQ.Length > ErrorLogPolicy.MaxQueryLength)
            {
                errors["q"] = [texts["error_log.query_max_length", ErrorLogPolicy.MaxQueryLength]];
            }

            var normalizedTag = ErrorLogPolicy.NormalizeTag(query["tag"].FirstOrDefault());
            if (normalizedTag is not null && normalizedTag.Length > ErrorLogPolicy.MaxTagLength)
            {
                errors["tag"] = [texts["error_log.tag_max_length", ErrorLogPolicy.MaxTagLength]];
            }

            var limit = ErrorLogPolicy.DefaultListLimit;
            var rawLimit = query["limit"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawLimit))
            {
                if (!int.TryParse(rawLimit, NumberStyles.Integer, CultureInfo.InvariantCulture, out limit)
                    || limit < 1
                    || limit > ErrorLogPolicy.MaxListLimit)
                {
                    errors["limit"] = [texts["error_log.limit_range"]];
                }
            }

            UpdatedAtCursor? cursor = null;
            var rawCursor = query["cursor"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawCursor))
            {
                if (UpdatedAtCursorCodec.TryDecode(rawCursor, out var decoded))
                {
                    cursor = decoded;
                }
                else
                {
                    errors["cursor"] = [texts["error_log.cursor_invalid"]];
                }
            }

            Guid? itemId = null;
            var rawItemId = query["itemId"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawItemId))
            {
                if (Guid.TryParse(rawItemId, out var parsedItemId))
                {
                    itemId = parsedItemId;
                }
                else
                {
                    errors["itemId"] = [texts["error_log.item_id_invalid"]];
                }
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            return Results.Ok(await service.ListAsync(userId, normalizedQ, normalizedTag, itemId, limit, cursor, cancellationToken));
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/error-logs", async (
            ErrorLogService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var read = await JsonBodyReader.ReadWithLimitAsync<CreateErrorLogRequest>(http, ErrorLogPolicy.MaxRequestBodyBytes, cancellationToken);
            if (read.TooLarge)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: ErrorLogPolicy.MaxContentBytes);
            }

            if (read.Value is null)
            {
                return ApiProblemWriter.ToResult(ApiError.ValidationFailed);
            }

            var request = read.Value;
            var normalizedSymptom = ErrorLogPolicy.NormalizeSymptom(request.Symptom);
            var rootCauseMd = ErrorLogPolicy.NormalizeMarkdown(request.RootCauseMd, out var rootCauseHasNull);
            var fixMd = ErrorLogPolicy.NormalizeMarkdown(request.FixMd, out var fixHasNull);
            var tagsResult = request.Tags is null
                ? new TagNormalizationResult([], TooMany: false, TooLong: false)
                : ErrorLogPolicy.NormalizeTags(request.Tags);

            var errors = new Dictionary<string, string[]>();
            if (normalizedSymptom is null)
            {
                errors["symptom"] = [texts["error_log.symptom_required"]];
            }

            if (rootCauseHasNull)
            {
                errors["rootCauseMd"] = [texts["error_log.content_nul_not_allowed"]];
            }

            if (fixHasNull)
            {
                errors["fixMd"] = [texts["error_log.content_nul_not_allowed"]];
            }

            if (tagsResult.TooMany || tagsResult.TooLong)
            {
                errors["tags"] = [texts["error_log.tags_invalid"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            // Kiểm 200 KB UTF-8 trước khi mở transaction hay đọc DB.
            if (ErrorLogPolicy.GetTotalUtf8Bytes(normalizedSymptom!, rootCauseMd, fixMd) > ErrorLogPolicy.MaxContentBytes)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: ErrorLogPolicy.MaxContentBytes);
            }

            var result = await service.CreateAsync(
                userId, normalizedSymptom!, rootCauseMd, fixMd, tagsResult.Tags, request.ItemId, cancellationToken);
            return result switch
            {
                CreateErrorLogResult.Created created => Results.Created($"/api/error-logs/{created.Response.Id}", created.Response),
                _ => ValidationResult(new Dictionary<string, string[]> { ["itemId"] = [texts["error_log.item_not_found"]] }),
            };
        })
        .RequireAuthorization();

        endpoints.MapGet("/api/error-logs/{id:guid}", async (
            Guid id,
            ErrorLogService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var detail = await service.GetAsync(userId, id, cancellationToken);
            return detail is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(detail);
        })
        .RequireAuthorization();

        endpoints.MapPut("/api/error-logs/{id:guid}", async (
            Guid id,
            ErrorLogService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var read = await JsonBodyReader.ReadWithLimitAsync<SaveErrorLogRequest>(http, ErrorLogPolicy.MaxRequestBodyBytes, cancellationToken);
            if (read.TooLarge)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: ErrorLogPolicy.MaxContentBytes);
            }

            if (read.Value is null)
            {
                return ApiProblemWriter.ToResult(ApiError.ValidationFailed);
            }

            var request = read.Value;
            var normalizedSymptom = ErrorLogPolicy.NormalizeSymptom(request.Symptom);
            var rootCauseMd = ErrorLogPolicy.NormalizeMarkdown(request.RootCauseMd, out var rootCauseHasNull);
            var fixMd = ErrorLogPolicy.NormalizeMarkdown(request.FixMd, out var fixHasNull);

            var errors = new Dictionary<string, string[]>();
            if (normalizedSymptom is null)
            {
                errors["symptom"] = [texts["error_log.symptom_required"]];
            }

            if (rootCauseHasNull)
            {
                errors["rootCauseMd"] = [texts["error_log.content_nul_not_allowed"]];
            }

            if (fixHasNull)
            {
                errors["fixMd"] = [texts["error_log.content_nul_not_allowed"]];
            }

            IReadOnlyList<string> sortedTags = [];
            if (request.Tags is null)
            {
                errors["tags"] = [texts["error_log.tags_required"]];
            }
            else
            {
                var tagsResult = ErrorLogPolicy.NormalizeTags(request.Tags);
                if (tagsResult.TooMany || tagsResult.TooLong)
                {
                    errors["tags"] = [texts["error_log.tags_invalid"]];
                }
                else
                {
                    sortedTags = tagsResult.Tags;
                }
            }

            if (request.Version is null or < 0)
            {
                errors["version"] = [texts["error_log.version_invalid"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            if (ErrorLogPolicy.GetTotalUtf8Bytes(normalizedSymptom!, rootCauseMd, fixMd) > ErrorLogPolicy.MaxContentBytes)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: ErrorLogPolicy.MaxContentBytes);
            }

            var result = await service.SaveAsync(
                userId, id, normalizedSymptom!, rootCauseMd, fixMd, sortedTags, request.ItemId, request.Version!.Value, cancellationToken);

            // Bản ghi lỗi không có lựa chọn ghi đè nên 409 chỉ kèm currentVersion, không kèm server (BR-42).
            return result switch
            {
                SaveErrorLogResult.Saved saved => Results.Ok(saved.Response),
                SaveErrorLogResult.Conflict conflict => ApiProblemWriter.ToResult(
                    ApiError.VersionConflict,
                    currentVersion: conflict.CurrentVersion),
                _ => ApiProblemWriter.ToResult(ApiError.NotFound),
            };
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/error-logs/{id:guid}", async (
            Guid id,
            ErrorLogService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var deleted = await service.DeleteAsync(userId, id, cancellationToken);
            return deleted is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(deleted);
        })
        .RequireAuthorization();

        endpoints.MapGet("/api/tags", async (
            ErrorLogService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var query = http.Request.Query;

            var normalizedPrefix = ErrorLogPolicy.NormalizeTag(query["prefix"].FirstOrDefault());
            if (normalizedPrefix is not null && normalizedPrefix.Length > ErrorLogPolicy.MaxTagLength)
            {
                errors["prefix"] = [texts["tag.prefix_max_length", ErrorLogPolicy.MaxTagLength]];
            }

            var limit = ErrorLogPolicy.DefaultTagLimit;
            var rawLimit = query["limit"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawLimit))
            {
                if (!int.TryParse(rawLimit, NumberStyles.Integer, CultureInfo.InvariantCulture, out limit)
                    || limit < 1
                    || limit > ErrorLogPolicy.MaxTagLimit)
                {
                    errors["limit"] = [texts["tag.limit_range"]];
                }
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            return Results.Ok(await service.SuggestTagsAsync(userId, normalizedPrefix, limit, cancellationToken));
        })
        .RequireAuthorization();
    }

    // Tự đọc claim sub/sid để giữ ranh giới module (ADR-0001), không phụ thuộc phần trong của Accounts.
    private static bool TryGetUserId(ClaimsPrincipal principal, out Guid userId)
    {
        userId = Guid.Empty;
        return Guid.TryParse(principal.FindFirst("sub")?.Value, out userId)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out _);
    }

    private static IResult ValidationResult(IDictionary<string, string[]> errors) =>
        Results.ValidationProblem(
            errors,
            statusCode: ApiError.ValidationFailed.Status,
            extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
}
