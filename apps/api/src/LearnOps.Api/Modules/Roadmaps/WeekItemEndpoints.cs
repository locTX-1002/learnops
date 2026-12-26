using System.Globalization;
using System.Security.Claims;
using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

public static class WeekItemEndpoints
{
    public static void MapWeekItemEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/roadmaps/{id:guid}/weeks", async (
            Guid id,
            CreateWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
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
                return ValidationResult(errors);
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
                MutationStatus.PositionOutOfRange => ValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["week.position_invalid"]],
                }),
                _ => Results.Created($"/api/weeks/{result.Week!.Id}", result.Week),
            };
        })
        .RequireAuthorization();

        endpoints.MapPatch("/api/weeks/{id:guid}", async (
            Guid id,
            RenameWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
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
                return ValidationResult(errors);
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
        .RequireAuthorization();

        endpoints.MapPost("/api/weeks/{id:guid}/items", async (
            Guid id,
            CreateItemRequest request,
            ItemService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var normalizedTitle = RoadmapPolicy.NormalizeTitle(request.Title);
            ValidateItemTitle(normalizedTitle, errors, texts);
            ValidateDescription(request.DescriptionMd, errors, texts);
            var normalizedUrl = ValidateAndNormalizeUrl(request.ResourceUrl, errors, texts);

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            var created = await service.CreateAsync(
                userId,
                id,
                normalizedTitle,
                request.DescriptionMd,
                normalizedUrl,
                cancellationToken);

            return created is null
                ? ApiProblemWriter.ToResult(ApiError.NotFound)
                : Results.Created($"/api/items/{created.Id}", created);
        })
        .RequireAuthorization();

        endpoints.MapPatch("/api/items/{id:guid}", async (
            Guid id,
            UpdateItemRequest request,
            ItemService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            if (request.Version is null or < 0)
            {
                errors["version"] = [texts["version.invalid"]];
            }

            var hasAnyField = request.Title.HasValue
                || request.DescriptionMd.HasValue
                || request.ResourceUrl.HasValue
                || request.Status.HasValue;

            if (!hasAnyField)
            {
                errors["fields"] = [texts["item.fields_required"]];
                return ValidationResult(errors);
            }

            var titlePatch = PatchValue<string>.Unset;
            if (request.Title.HasValue)
            {
                var normalizedTitle = RoadmapPolicy.NormalizeTitle(request.Title.Value);
                ValidateItemTitle(normalizedTitle, errors, texts);
                titlePatch = PatchValue<string>.From(normalizedTitle);
            }

            var descriptionPatch = PatchValue<string?>.Unset;
            if (request.DescriptionMd.HasValue)
            {
                ValidateDescription(request.DescriptionMd.Value, errors, texts);
                descriptionPatch = PatchValue<string?>.From(request.DescriptionMd.Value);
            }

            var urlPatch = PatchValue<string?>.Unset;
            if (request.ResourceUrl.HasValue)
            {
                var normalizedUrl = ValidateAndNormalizeUrl(request.ResourceUrl.Value, errors, texts);
                urlPatch = PatchValue<string?>.From(normalizedUrl);
            }

            var statusPatch = PatchValue<ItemStatus>.Unset;
            if (request.Status.HasValue)
            {
                if (RoadmapPolicy.TryParseItemStatus(request.Status.Value, out var parsedStatus))
                {
                    statusPatch = PatchValue<ItemStatus>.From(parsedStatus);
                }
                else
                {
                    errors["status"] = [texts["item.status_invalid"]];
                }
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            var result = await service.UpdateAsync(
                userId,
                id,
                new UpdateItemPatch(titlePatch, descriptionPatch, urlPatch, statusPatch),
                request.Version!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                _ => Results.Ok(result.Item),
            };
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/weeks/{id:guid}/move", async (
            Guid id,
            MoveWeekRequest request,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            if (request.Position is null or < 1)
            {
                errors["position"] = [texts["item.position_invalid"]];
            }

            if (request.StructureVersion is null or < 0)
            {
                errors["structureVersion"] = [texts["version.invalid"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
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
                MutationStatus.PositionOutOfRange => ValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["item.position_invalid"]],
                }),
                _ => Results.Ok(result.Move),
            };
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/weeks/{id:guid}", async (
            Guid id,
            WeekService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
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
                return ValidationResult(errors);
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
                MutationStatus.ItemsActionRequired => ValidationResult(new Dictionary<string, string[]>
                {
                    ["itemsAction"] = [texts["week.items_action_required"]],
                }),
                MutationStatus.InvalidTargetWeek => ValidationResult(new Dictionary<string, string[]>
                {
                    ["targetWeekId"] = [texts["week.target_week_invalid"]],
                }),
                _ => Results.Ok(result.Deleted),
            };
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/items/{id:guid}/move", async (
            Guid id,
            MoveItemRequest request,
            ItemService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            Guid? targetWeekId = null;
            if (request.TargetWeekId is not null)
            {
                if (Guid.TryParse(request.TargetWeekId, out var parsedTargetWeekId))
                {
                    targetWeekId = parsedTargetWeekId;
                }
                else
                {
                    errors["targetWeekId"] = [texts["item.target_week_invalid"]];
                }
            }

            if (request.Position is null or < 1)
            {
                errors["position"] = [texts["item.position_invalid"]];
            }

            if (request.Version is null or < 0)
            {
                errors["version"] = [texts["version.invalid"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            var result = await service.MoveAsync(
                userId,
                id,
                targetWeekId,
                request.Position!.Value,
                request.Version!.Value,
                cancellationToken);

            return result.Status switch
            {
                MutationStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                MutationStatus.Conflict => VersionConflictResult(result.CurrentVersion!.Value),
                MutationStatus.InvalidTargetWeek => ValidationResult(new Dictionary<string, string[]>
                {
                    ["targetWeekId"] = [texts["item.target_week_invalid"]],
                }),
                MutationStatus.PositionOutOfRange => ValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["item.position_invalid"]],
                }),
                _ => Results.Ok(result.Move),
            };
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/items/{id:guid}", async (
            Guid id,
            ItemService service,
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
    }

    private static bool TryGetUserId(ClaimsPrincipal principal, out Guid userId)
    {
        userId = Guid.Empty;
        return Guid.TryParse(principal.FindFirst("sub")?.Value, out userId)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out _);
    }

    private static void ValidateItemTitle(
        string normalizedTitle,
        Dictionary<string, string[]> errors,
        IStringLocalizer<ErrorTexts> texts)
    {
        if (normalizedTitle.Length == 0)
        {
            errors["title"] = [texts["item.title_required"]];
        }
        else if (normalizedTitle.Length > RoadmapPolicy.MaxTitleLength)
        {
            errors["title"] = [texts["item.title_max_length", RoadmapPolicy.MaxTitleLength]];
        }
    }

    private static void ValidateDescription(
        string? descriptionMd,
        Dictionary<string, string[]> errors,
        IStringLocalizer<ErrorTexts> texts)
    {
        if (descriptionMd is null)
        {
            return;
        }

        if (RoadmapPolicy.ContainsNul(descriptionMd))
        {
            errors["descriptionMd"] = [texts["item.description_invalid"]];
        }
        else if (descriptionMd.Length > RoadmapPolicy.MaxItemDescriptionLength)
        {
            errors["descriptionMd"] = [texts["item.description_max_length", RoadmapPolicy.MaxItemDescriptionLength]];
        }
    }

    private static string? ValidateAndNormalizeUrl(
        string? resourceUrl,
        Dictionary<string, string[]> errors,
        IStringLocalizer<ErrorTexts> texts)
    {
        var normalized = RoadmapPolicy.NormalizeOptionalText(resourceUrl);
        if (normalized is null)
        {
            return null;
        }

        if (normalized.Length > RoadmapPolicy.MaxResourceUrlLength)
        {
            errors["resourceUrl"] = [texts["item.resource_url_max_length", RoadmapPolicy.MaxResourceUrlLength]];
        }
        else if (!RoadmapPolicy.IsValidResourceUrl(normalized))
        {
            errors["resourceUrl"] = [texts["item.resource_url_invalid"]];
        }

        return normalized;
    }

    private static IResult ValidationResult(Dictionary<string, string[]> errors) =>
        Results.ValidationProblem(
            errors,
            statusCode: ApiError.ValidationFailed.Status,
            extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });

    private static IResult VersionConflictResult(int currentVersion) =>
        ApiProblemWriter.ToResult(ApiError.VersionConflict, currentVersion: currentVersion);
}
