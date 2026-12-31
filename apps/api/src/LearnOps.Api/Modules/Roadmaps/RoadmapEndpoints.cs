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

        endpoints.MapPost("/api/roadmaps/from-draft", async (
            CreateRoadmapFromDraftRequest request,
            RoadmapService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var normalized = RoadmapPolicy.NormalizeTitle(request.Title ?? "");
            if (ValidateTitle(normalized, texts) is { } titleError)
            {
                return titleError;
            }

            if (request.Weeks is null || request.Weeks.Count is 0 or > 12)
            {
                return ApiProblemWriter.ToValidationResult(
                    new Dictionary<string, string[]> { ["weeks"] = ["Lộ trình cần từ 1 đến 12 tuần."] });
            }

            foreach (var week in request.Weeks)
            {
                if (week is null || !IsValidDraftName(week.Title, RoadmapPolicy.MaxWeekNameLength))
                {
                    return ApiProblemWriter.ToValidationResult(
                        new Dictionary<string, string[]> { ["weeks"] = ["Tên tuần cần từ 1 đến 100 ký tự."] });
                }

                if (week.Items is null || week.Items.Count is 0 or > 8)
                {
                    return ApiProblemWriter.ToValidationResult(
                        new Dictionary<string, string[]> { ["items"] = ["Mỗi tuần cần từ 1 đến 8 bài học."] });
                }

                foreach (var item in week.Items)
                {
                    if (item is null || !IsValidDraftName(item.Title, 120))
                    {
                        return ApiProblemWriter.ToValidationResult(
                            new Dictionary<string, string[]> { ["items"] = ["Tên bài học cần từ 1 đến 120 ký tự."] });
                    }

                    if (item.DescriptionMd is { } description
                        && (description.Length > 2_000 || RoadmapPolicy.ContainsNul(description)))
                    {
                        return ApiProblemWriter.ToValidationResult(
                            new Dictionary<string, string[]> { ["items"] = ["Mô tả bài học tối đa 2.000 ký tự và không chứa ký tự lạ."] });
                    }
                }
            }

            var created = await service.CreateFromDraftAsync(
                userId,
                request with { Title = normalized },
                cancellationToken);
            return Results.Created($"/api/roadmaps/{created.Id}", created);
        })
        .Describe(ApiGroup.Roadmaps, "CreateRoadmapFromDraft", "Lưu bản nháp lộ trình (đã qua người dùng duyệt/chỉnh) trong một giao dịch.")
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

    private static bool IsValidDraftName(string? name, int maxLength) =>
        !string.IsNullOrWhiteSpace(name) && name.Trim().Length <= maxLength && !RoadmapPolicy.ContainsNul(name);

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

public sealed record DraftRoadmapItemInput(string Title, string? DescriptionMd);

public sealed record DraftRoadmapWeekInput(string Title, IReadOnlyList<DraftRoadmapItemInput> Items);

public sealed record CreateRoadmapFromDraftRequest(string Title, IReadOnlyList<DraftRoadmapWeekInput> Weeks);
