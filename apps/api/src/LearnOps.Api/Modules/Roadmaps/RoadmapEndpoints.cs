using System.Security.Claims;
using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapEndpoints
{
    public static void MapRoadmapEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/roadmaps", async (
            RoadmapService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return Results.Ok(await service.ListAsync(userId, cancellationToken));
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps", async (
            CreateRoadmapRequest request,
            RoadmapService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var normalized = RoadmapPolicy.NormalizeTitle(request.Title);
            if (ValidateTitle(normalized, texts) is { } validationError)
            {
                return validationError;
            }

            var created = await service.CreateAsync(userId, normalized, cancellationToken);
            return Results.Created($"/api/roadmaps/{created.Id}", created);
        })
        .RequireAuthorization();

        endpoints.MapGet("/api/roadmaps/{id:guid}", async (
            Guid id,
            RoadmapService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var detail = await service.GetDetailAsync(userId, id, cancellationToken);
            return detail is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(detail);
        })
        .RequireAuthorization();

        endpoints.MapPatch("/api/roadmaps/{id:guid}", async (
            Guid id,
            RenameRoadmapRequest request,
            RoadmapService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var normalized = RoadmapPolicy.NormalizeTitle(request.Title);
            if (ValidateTitle(normalized, texts) is { } validationError)
            {
                return validationError;
            }

            var renamed = await service.RenameAsync(userId, id, normalized, cancellationToken);
            return renamed is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(renamed);
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/roadmaps/{id:guid}", async (
            Guid id,
            RoadmapService service,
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

    // Tự đọc claim sub/sid để giữ ranh giới module (ADR-0001), không phụ thuộc phần trong của Accounts.
    private static bool TryGetUserId(ClaimsPrincipal principal, out Guid userId)
    {
        userId = Guid.Empty;
        return Guid.TryParse(principal.FindFirst("sub")?.Value, out userId)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out _);
    }

    private static IResult? ValidateTitle(string normalizedTitle, IStringLocalizer<ErrorTexts> texts)
    {
        if (normalizedTitle.Length == 0)
        {
            return ValidationResult(texts["roadmap.title_required"]);
        }

        if (normalizedTitle.Length > RoadmapPolicy.MaxTitleLength)
        {
            return ValidationResult(texts["roadmap.title_max_length", RoadmapPolicy.MaxTitleLength]);
        }

        return null;
    }

    private static IResult ValidationResult(string message) =>
        Results.ValidationProblem(
            new Dictionary<string, string[]> { ["title"] = [message] },
            statusCode: ApiError.ValidationFailed.Status,
            extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
}
