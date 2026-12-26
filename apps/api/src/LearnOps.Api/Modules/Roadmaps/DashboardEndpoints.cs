using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;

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
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return Results.Ok(await service.GetAsync(userId, cancellationToken));
        })
        .Describe(ApiGroup.Dashboard, "GetDashboard", "Mục của tuần hiện tại, phần trăm từng lộ trình, số lỗi 7 ngày.")
        .RequireAuthorization();
    }
}
