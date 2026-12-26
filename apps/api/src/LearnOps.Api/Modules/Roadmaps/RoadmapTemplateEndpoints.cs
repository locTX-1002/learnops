using System.Security.Claims;
using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapTemplateEndpoints
{
    public static void MapRoadmapTemplateEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/roadmap-templates", async (
            RoadmapTemplateService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var templates = await service.ListAsync(userId, cancellationToken);
            return templates is null
                ? ApiProblemWriter.ToResult(ApiError.Unauthenticated)
                : Results.Ok(templates);
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/from-template", async (
            CreateRoadmapFromTemplateRequest request,
            RoadmapTemplateService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var normalizedTemplateId = RoadmapPolicy.NormalizeTitle(request.TemplateId);
            if (normalizedTemplateId.Length == 0)
            {
                return Results.ValidationProblem(
                    new Dictionary<string, string[]> { ["templateId"] = [texts["roadmap.template_id_required"]] },
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var result = await service.CreateFromTemplateAsync(userId, normalizedTemplateId, cancellationToken);
            return result.Status switch
            {
                CreateFromTemplateStatus.Unauthenticated => ApiProblemWriter.ToResult(ApiError.Unauthenticated),
                CreateFromTemplateStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                _ => Results.Created($"/api/roadmaps/{result.Roadmap!.Id}", result.Roadmap),
            };
        })
        .RequireAuthorization();
    }

    private static bool TryGetUserId(ClaimsPrincipal principal, out Guid userId)
    {
        userId = Guid.Empty;
        return Guid.TryParse(principal.FindFirst("sub")?.Value, out userId)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out _);
    }
}
