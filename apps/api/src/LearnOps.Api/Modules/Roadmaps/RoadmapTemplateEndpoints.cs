using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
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
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var templates = await service.ListAsync(userId, cancellationToken);
            return templates is null
                ? ApiProblemWriter.ToResult(ApiError.Unauthenticated)
                : Results.Ok(templates);
        })
        .Describe(ApiGroup.Roadmaps, "ListRoadmapTemplates", "Danh sách lộ trình mẫu để xem trước.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/from-template", async (
            CreateRoadmapFromTemplateRequest request,
            RoadmapTemplateService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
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
            return ToHttpResult(result);
        })
        .Describe(ApiGroup.Roadmaps, "CreateRoadmapFromTemplate", "Lên tàu một khóa mẫu; đang học rồi thì trả lộ trình đó.")
        .RequireAuthorization();

        endpoints.MapGet("/api/roadmap-templates/{templateId}/items/{number:int}", async (
            string templateId,
            int number,
            RoadmapTemplateService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var lesson = await service.GetLessonAsync(userId, templateId, number, cancellationToken);
            return lesson is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(lesson);
        })
        .Describe(ApiGroup.Roadmaps, "GetRoadmapTemplateItem", "Xem thử một bài của khóa mẫu.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/{id:guid}/restart", async (
            Guid id,
            RoadmapTemplateService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
            http.User.TryGetUserId(out var userId)
                ? ToHttpResult(await service.RestartAsync(userId, id, cancellationToken))
                : ApiProblemWriter.ToResult(ApiError.Unauthenticated))
        .Describe(ApiGroup.Roadmaps, "RestartRoadmap", "Bắt đầu lại khóa từ 0%, tạm dừng lộ trình cũ.")
        .RequireAuthorization();

        endpoints.MapPost("/api/roadmaps/{id:guid}/sync-content", async (
            Guid id,
            RoadmapTemplateService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var synced = await service.SyncContentAsync(userId, id, cancellationToken);
            return synced is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(synced);
        })
        .Describe(ApiGroup.Roadmaps, "SyncRoadmapContent", "Cập nhật nội dung bài giảng, link và mã màn chơi từ khóa mẫu mới nhất, giữ nguyên tiến độ.")
        .RequireAuthorization();
    }

    private static IResult ToHttpResult(CreateFromTemplateResult result) => result.Status switch
    {
        CreateFromTemplateStatus.Unauthenticated => ApiProblemWriter.ToResult(ApiError.Unauthenticated),
        CreateFromTemplateStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
        CreateFromTemplateStatus.Existing => Results.Ok(result.Roadmap),
        _ => Results.Created($"/api/roadmaps/{result.Roadmap!.Id}", result.Roadmap),
    };
}

public sealed record SyncRoadmapContentResponse(int UpdatedItems);
