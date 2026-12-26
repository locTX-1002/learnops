using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;

namespace LearnOps.Api.Modules.Roadmaps;

public static class ItemDetailEndpoints
{
    public static void MapItemDetailEndpoints(this IEndpointRouteBuilder endpoints)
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
        .RequireAuthorization();
    }
}
