using System.Globalization;
using System.Security.Claims;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Platform.Trash;

public static class TrashEndpoints
{
    public static void MapTrashEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/trash", async (
            TrashService service,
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

            ActivityEntityType? type = null;
            var rawType = query["type"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawType))
            {
                if (TrashPolicy.TryParseType(rawType, out var parsed))
                {
                    type = parsed;
                }
                else
                {
                    errors["type"] = [texts["trash.type_invalid"]];
                }
            }

            var limit = TrashPolicy.DefaultLimit;
            var rawLimit = query["limit"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawLimit)
                && (!int.TryParse(rawLimit, NumberStyles.Integer, CultureInfo.InvariantCulture, out limit)
                    || limit < 1
                    || limit > TrashPolicy.MaxLimit))
            {
                errors["limit"] = [texts["trash.limit_range"]];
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
                    errors["cursor"] = [texts["trash.cursor_invalid"]];
                }
            }

            return errors.Count > 0
                ? ValidationResult(errors)
                : Results.Ok(await service.ListAsync(userId, type, limit, cursor, cancellationToken));
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/trash/batches/{batchId:guid}/undo", async (
            Guid batchId,
            TrashService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return await service.UndoAsync(userId, batchId, cancellationToken) switch
            {
                UndoOutcome.Undone => Results.NoContent(),
                UndoOutcome.Expired => ApiProblemWriter.ToResult(ApiError.UndoExpired),
                UndoOutcome.Conflict => ApiProblemWriter.ToResult(ApiError.UndoConflict),
                _ => ApiProblemWriter.ToResult(ApiError.NotFound),
            };
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/trash/{type}/{id:guid}/restore", async (
            string type,
            Guid id,
            TrashService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            if (!TrashPolicy.TryParseType(type, out var parsed))
            {
                return InvalidType(texts);
            }

            var result = await service.RestoreAsync(userId, parsed, id, cancellationToken);
            return result.Status switch
            {
                TrashStatus.Ok => Results.Ok(new RestoreResponse(type, id, result.WeekId, result.Position)),
                TrashStatus.ParentInTrash => ApiProblemWriter.ToResult(
                    ApiError.ParentInTrash,
                    parent: new TrashParentResponse(TrashPolicy.FormatType(ActivityEntityType.Roadmap), result.RoadmapId!.Value)),
                TrashStatus.WeekRequired => ApiProblemWriter.ToResult(ApiError.WeekRequired),
                _ => ApiProblemWriter.ToResult(ApiError.NotFound),
            };
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/trash/{type}/{id:guid}", async (
            string type,
            Guid id,
            TrashService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            if (!TrashPolicy.TryParseType(type, out var parsed))
            {
                return InvalidType(texts);
            }

            return await service.PurgeAsync(userId, parsed, id, cancellationToken)
                ? Results.NoContent()
                : ApiProblemWriter.ToResult(ApiError.NotFound);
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

    private static IResult InvalidType(IStringLocalizer<ErrorTexts> texts) =>
        ValidationResult(new Dictionary<string, string[]> { ["type"] = [texts["trash.type_invalid"]] });

    private static IResult ValidationResult(Dictionary<string, string[]> errors) =>
        Results.ValidationProblem(errors, extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
}
