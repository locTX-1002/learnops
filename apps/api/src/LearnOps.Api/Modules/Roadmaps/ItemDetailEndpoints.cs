using System.Security.Claims;
using LearnOps.Api.Common.Errors;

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
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var detail = await service.GetDetailAsync(userId, id, cancellationToken);
            return detail is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(detail);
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
}
