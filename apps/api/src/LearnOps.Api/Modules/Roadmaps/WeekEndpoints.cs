using System.Globalization;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Tuần trong lộ trình: thêm, đổi tên, đổi thứ tự, xóa.</summary>
public static class WeekEndpoints
{
    public static void MapWeekEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/roadmaps/{id:guid}/weeks", async (
            Guid id,
            CreateWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var normalizedName = RoadmapPolicy.NormalizeOptionalText(request.Name);
            if (normalizedName is not null && normalizedName.Length > RoadmapPolicy.MaxWeekNameLength)
            {
                errors["name"] = [texts["week.name_max_length", RoadmapPolicy.MaxWeekNameLength]];
            }

            if (request.Position is < 1)
            {
                errors["position"] = [texts["week.position_invalid"]];
            }

            if (request.StructureVersion is null or < 0)
            {
                errors["structureVersion"] = [texts["version.invalid"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await service.CreateAsync(
                userId,
                id,
                normalizedName,
                request.Position,
                request.StructureVersion!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                MutationStatus.PositionOutOfRange => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["week.position_invalid"]],
                }),
                _ => Results.Created($"/api/weeks/{result.Week!.Id}", result.Week),
            };
        })
        .Describe(ApiGroup.Weeks, "AddWeek", "Thêm hoặc chèn tuần vào lộ trình.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/weeks/{id:guid}", async (
            Guid id,
            RenameWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var normalizedName = RoadmapPolicy.NormalizeOptionalText(request.Name.Value);
            if (!request.Name.HasValue)
            {
                errors["name"] = [texts["week.name_missing"]];
            }
            else if (normalizedName is not null && normalizedName.Length > RoadmapPolicy.MaxWeekNameLength)
            {
                errors["name"] = [texts["week.name_max_length", RoadmapPolicy.MaxWeekNameLength]];
            }

            if (request.Version is null or < 0)
            {
                errors["version"] = [texts["version.invalid"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await service.RenameAsync(
                userId,
                id,
                normalizedName,
                request.Version!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                _ => Results.Ok(result.Week),
            };
        })
        .Describe(ApiGroup.Weeks, "RenameWeek", "Đổi tên tuần.")
        .RequireAuthorization();

        endpoints.MapPost("/api/weeks/{id:guid}/move", async (
            Guid id,
            MoveWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            if (request.Position is null or < 1)
            {
                errors["position"] = [texts["week.position_invalid"]];
            }

            if (request.StructureVersion is null or < 0)
            {
                errors["structureVersion"] = [texts["version.invalid"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await service.MoveAsync(
                userId,
                id,
                request.Position!.Value,
                request.StructureVersion!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                MutationStatus.PositionOutOfRange => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["week.position_invalid"]],
                }),
                _ => Results.Ok(result.Move),
            };
        })
        .Describe(ApiGroup.Weeks, "MoveWeek", "Đổi thứ tự tuần.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/weeks/{id:guid}", async (
            Guid id,
            WeekDeleteService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var query = http.Request.Query;
            var errors = new Dictionary<string, string[]>();

            int? structureVersion = null;
            var rawVersion = query["structureVersion"].FirstOrDefault();
            if (string.IsNullOrEmpty(rawVersion)
                || !int.TryParse(rawVersion, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsedVersion)
                || parsedVersion < 0)
            {
                errors["structureVersion"] = [texts["version.invalid"]];
            }
            else
            {
                structureVersion = parsedVersion;
            }

            WeekItemsAction? itemsAction = null;
            var rawAction = query["itemsAction"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawAction))
            {
                if (rawAction == "move")
                {
                    itemsAction = WeekItemsAction.Move;
                }
                else if (rawAction == "trash")
                {
                    itemsAction = WeekItemsAction.Trash;
                }
                else
                {
                    errors["itemsAction"] = [texts["week.items_action_invalid"]];
                }
            }

            Guid? targetWeekId = null;
            var rawTargetWeekId = query["targetWeekId"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawTargetWeekId))
            {
                if (Guid.TryParse(rawTargetWeekId, out var parsedTargetId))
                {
                    targetWeekId = parsedTargetId;
                }
                else
                {
                    errors["targetWeekId"] = [texts["week.target_week_invalid"]];
                }
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await service.DeleteAsync(
                userId,
                id,
                itemsAction,
                targetWeekId,
                structureVersion!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                MutationStatus.ItemsActionRequired => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["itemsAction"] = [texts["week.items_action_required"]],
                }),
                MutationStatus.InvalidTargetWeek => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["targetWeekId"] = [texts["week.target_week_invalid"]],
                }),
                _ => Results.Ok(result.Deleted),
            };
        })
        .Describe(ApiGroup.Weeks, "TrashWeek", "Cho tuần vào thùng rác; mục học chuyển tuần khác hoặc vào thùng rác theo.")
        .RequireAuthorization();
    }

    private static IResult VersionConflictResult(int currentVersion) =>
        ApiProblemWriter.ToResult(ApiError.VersionConflict, currentVersion: currentVersion);
}
