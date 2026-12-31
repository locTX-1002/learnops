using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Common.Time;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

public static class TodayEndpoints
{
    public static void MapTodayEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/today", async (
            TodayService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var rawTz = http.Request.Query["tz"].FirstOrDefault();
            if (!StudyDay.TryParseIanaTimeZone(rawTz, out var zone, out var ianaId))
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["tz"] = [texts["today.timezone_invalid"]] });
            }

            var response = await service.GetAsync(userId, zone, ianaId, cancellationToken);
            return response is null
                ? ApiProblemWriter.ToResult(ApiError.Unauthenticated)
                : Results.Ok(response);
        })
        .Describe(ApiGroup.Dashboard, "GetToday", "Ba việc hôm nay và tiến độ mục tiêu ngày theo múi giờ người học.")
        .RequireAuthorization();
    }
}
