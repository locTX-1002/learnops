using System.Globalization;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Common.Time;
using Microsoft.Extensions.Localization;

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

        endpoints.MapGet("/api/dashboard/activity", async (
            DashboardActivityService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var query = http.Request.Query;

            var days = DashboardActivityService.DefaultDays;
            var rawDays = query["days"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawDays))
            {
                if (int.TryParse(rawDays, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsedDays))
                {
                    days = Math.Clamp(parsedDays, DashboardActivityService.MinDays, DashboardActivityService.MaxDays);
                }
                else
                {
                    errors["days"] = [texts["dashboard.days_invalid"]];
                }
            }

            // Không gửi tz thì dùng giờ Việt Nam (giống ReviewEndpoints) để đồng nhất ranh giới ngày học.
            var rawTz = query["tz"].FirstOrDefault();
            var candidateTz = string.IsNullOrEmpty(rawTz) ? StudyDay.DefaultTimezone : rawTz;
            if (!StudyDay.TryParseIanaTimeZone(candidateTz, out var zone, out var ianaId))
            {
                errors["tz"] = [texts["today.timezone_invalid"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            return Results.Ok(await service.GetAsync(userId, days, zone, ianaId, cancellationToken));
        })
        .Describe(ApiGroup.Dashboard, "GetDashboardActivity", "Bản đồ hoạt động học tập và chuỗi ngày liên tiếp theo múi giờ người học.")
        .RequireAuthorization();
    }
}
