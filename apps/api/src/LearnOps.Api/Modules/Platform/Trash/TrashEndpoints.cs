using System.Globalization;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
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
            if (!http.User.TryGetUserId(out var userId))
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
                ? ApiProblemWriter.ToValidationResult(errors)
                : Results.Ok(await service.ListAsync(userId, type, limit, cursor, cancellationToken));
        })
        .Describe(ApiGroup.Trash, "ListTrash", "Danh sách thùng rác.")
        .RequireAuthorization();

        endpoints.MapPost("/api/trash/batches/{batchId:guid}/undo", async (
            Guid batchId,
            TrashService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
        .Describe(ApiGroup.Trash, "UndoTrash", "Hoàn tác lần xóa vừa rồi trong 10 giây.")
        .RequireAuthorization();

        endpoints.MapPost("/api/trash/{type}/{id:guid}/restore", async (
            string type,
            Guid id,
            TrashService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
                TrashStatus.HomeworkExists => ApiProblemWriter.ToResult(ApiError.HomeworkExists),
                _ => ApiProblemWriter.ToResult(ApiError.NotFound),
            };
        })
        .Describe(ApiGroup.Trash, "RestoreFromTrash", "Khôi phục một mục từ thùng rác.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/trash/{type}/{id:guid}", async (
            string type,
            Guid id,
            TrashService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
        .Describe(ApiGroup.Trash, "PurgeFromTrash", "Xóa vĩnh viễn, không lấy lại được.")
        .RequireAuthorization();
    }

    private static IResult InvalidType(IStringLocalizer<ErrorTexts> texts) =>
        ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]> { ["type"] = [texts["trash.type_invalid"]] });
}
