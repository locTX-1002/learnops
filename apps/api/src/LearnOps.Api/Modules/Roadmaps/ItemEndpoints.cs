using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Mục học: xem, thêm vào tuần, sửa, chuyển chỗ, xóa.</summary>
public static class ItemEndpoints
{
    public static void MapItemEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/items/{id:guid}", async (
            Guid id,
            ItemDetailService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var detail = await service.GetDetailAsync(userId, id, cancellationToken);
            return detail is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(detail);
        })
        .Describe(ApiGroup.Items, "GetItem", "Xem mục học kèm ghi chú và lỗi gắn vào.")
        .RequireAuthorization();

        endpoints.MapPost("/api/weeks/{id:guid}/items", async (
            Guid id,
            CreateItemRequest request,
            ItemService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
                return ApiProblemWriter.ToValidationResult(errors);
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
        .Describe(ApiGroup.Items, "AddItem", "Thêm mục học vào tuần.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/items/{id:guid}", async (
            Guid id,
            UpdateItemRequest request,
            ItemService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
                return ApiProblemWriter.ToValidationResult(errors);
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
                return ApiProblemWriter.ToValidationResult(errors);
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
                MutationStatus.WeekLocked => ApiProblemWriter.ToResult(ApiError.WeekLocked),
                _ => Results.Ok(result.Item),
            };
        })
        .Describe(ApiGroup.Items, "UpdateItem", "Sửa tên, mô tả, link hoặc trạng thái mục học.")
        .RequireAuthorization();

        endpoints.MapPost("/api/items/{id:guid}/move", async (
            Guid id,
            MoveItemRequest request,
            ItemMoveService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
                return ApiProblemWriter.ToValidationResult(errors);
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
                MutationStatus.InvalidTargetWeek => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["targetWeekId"] = [texts["item.target_week_invalid"]],
                }),
                MutationStatus.PositionOutOfRange => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["position"] = [texts["item.position_invalid"]],
                }),
                _ => Results.Ok(result.Move),
            };
        })
        .Describe(ApiGroup.Items, "MoveItem", "Chuyển mục học sang tuần khác hoặc đổi thứ tự.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/items/{id:guid}", async (
            Guid id,
            ItemDeleteService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var deleted = await service.DeleteAsync(userId, id, cancellationToken);
            return deleted is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(deleted);
        })
        .Describe(ApiGroup.Items, "TrashItem", "Cho mục học vào thùng rác.")
        .RequireAuthorization();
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

    private static IResult VersionConflictResult(int currentVersion) =>
        ApiProblemWriter.ToResult(ApiError.VersionConflict, currentVersion: currentVersion);
}
