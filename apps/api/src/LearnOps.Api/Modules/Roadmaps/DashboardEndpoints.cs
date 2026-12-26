using System.Security.Claims;
using LearnOps.Api.Common.Errors;

namespace LearnOps.Api.Modules.Roadmaps;

public static class DashboardEndpoints
{
    public static void MapDashboardEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/dashboard", async (
            DashboardService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return Results.Ok(await service.GetAsync(userId, cancellationToken));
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
