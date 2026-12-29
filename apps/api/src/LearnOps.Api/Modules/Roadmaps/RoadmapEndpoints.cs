using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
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
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return Results.Ok(await service.ListAsync(userId, cancellationToken));
        })
        .Describe(ApiGroup.Roadmaps, "ListRoadmaps", "Danh sách lộ trình kèm phần trăm.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps", async (
            CreateRoadmapRequest request,
            RoadmapService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
        .Describe(ApiGroup.Roadmaps, "CreateRoadmap", "Tạo lộ trình trống.")
        .RequireAuthorization();

        endpoints.MapGet("/api/roadmaps/{id:guid}", async (
            Guid id,
            RoadmapService service,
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
        .Describe(ApiGroup.Roadmaps, "GetRoadmap", "Xem lộ trình kèm tuần và mục học.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/roadmaps/{id:guid}", async (
            Guid id,
            RenameRoadmapRequest request,
            RoadmapService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
        .Describe(ApiGroup.Roadmaps, "RenameRoadmap", "Đổi tên lộ trình.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/roadmaps/{id:guid}", async (
            Guid id,
            RoadmapService service,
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
        .Describe(ApiGroup.Roadmaps, "TrashRoadmap", "Cho lộ trình vào thùng rác.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/{id:guid}/pause", async (
            Guid id,
            RoadmapPauseService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var paused = await service.PauseAsync(userId, id, cancellationToken);
            return paused is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(paused);
        })
        .Describe(ApiGroup.Roadmaps, "PauseRoadmap", "Tạm dừng khóa, giữ nguyên tiến độ.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/{id:guid}/resume", async (
            Guid id,
            RoadmapPauseService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var resumed = await service.ResumeAsync(userId, id, cancellationToken);
            return resumed is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(resumed);
        })
        .Describe(ApiGroup.Roadmaps, "ResumeRoadmap", "Học tiếp khóa đang tạm dừng.")
        .RequireAuthorization();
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
