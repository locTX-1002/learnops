using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Bài tập về nhà của tuần: xem, soạn, tích tiêu chí, nộp link, xóa (FR-17).</summary>
public static class HomeworkEndpoints
{
    public static void MapHomeworkEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/homeworks/{id:guid}", async (
            Guid id, HomeworkService service, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var homework = await service.GetAsync(userId, id, cancellationToken);
            return homework is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(homework);
        })
        .Describe(ApiGroup.Homeworks, "GetHomework", "Đề bài, gợi ý, tiêu chí và bài đã nộp.")
        .RequireAuthorization();

        endpoints.MapPost("/api/weeks/{id:guid}/homework", async (
            Guid id,
            CreateHomeworkRequest request,
            HomeworkService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var validator = new HomeworkValidator(texts);
            var content = validator.ValidateNew(request);
            if (validator.Errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(validator.Errors);
            }

            var result = await service.CreateAsync(userId, id, content, cancellationToken);
            return result.Status == HomeworkStatus.Ok
                ? Results.Created($"/api/homeworks/{result.Homework!.Id}", result.Homework)
                : ToProblem(result, texts);
        })
        .Describe(ApiGroup.Homeworks, "AddHomework", "Thêm bài tập cho tuần chưa có bài tập.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/homeworks/{id:guid}", async (
            Guid id,
            UpdateHomeworkRequest request,
            HomeworkService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var validator = new HomeworkValidator(texts);
            var version = validator.Version(request.Version);
            var patch = validator.Validate(request);
            if (validator.Errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(validator.Errors);
            }

            var result = await service.UpdateAsync(userId, id, patch, version, cancellationToken);
            return result.Status == HomeworkStatus.Ok ? Results.Ok(result.Homework) : ToProblem(result, texts);
        })
        .Describe(ApiGroup.Homeworks, "UpdateHomework", "Sửa đề, gợi ý, tiêu chí hoặc lưu dở link bài làm.")
        .RequireAuthorization();

        endpoints.MapPatch("/api/homeworks/{id:guid}/criteria/{criterionId:guid}", async (
            Guid id,
            Guid criterionId,
            TickCriterionRequest request,
            HomeworkService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            if (request.IsMet is null)
            {
                return ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["isMet"] = [texts["homework.is_met_required"]],
                });
            }

            var result = await service.TickAsync(userId, id, criterionId, request.IsMet.Value, cancellationToken);
            return result.Status == HomeworkStatus.Ok ? Results.Ok(result.Homework) : ToProblem(result, texts);
        })
        .Describe(ApiGroup.Homeworks, "TickHomeworkCriterion", "Tích hoặc bỏ tích một tiêu chí.")
        .RequireAuthorization();

        endpoints.MapPost("/api/homeworks/{id:guid}/submit", async (
            Guid id,
            SubmitHomeworkRequest request,
            HomeworkService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var validator = new HomeworkValidator(texts);
            var version = validator.Version(request.Version);
            var url = validator.Link(request.SubmissionUrl);
            if (url is null)
            {
                validator.Errors["submissionUrl"] = [texts["homework.submission_url_required"]];
            }

            if (validator.Errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(validator.Errors);
            }

            var result = await service.SubmitAsync(userId, id, url!, version, cancellationToken);
            return result.Status == HomeworkStatus.Ok ? Results.Ok(result.Homework) : ToProblem(result, texts);
        })
        .Describe(ApiGroup.Homeworks, "SubmitHomework", "Nộp link bài làm, tuần sau mở ra.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/homeworks/{id:guid}", async (
            Guid id, HomeworkService service, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var deleted = await service.DeleteAsync(userId, id, cancellationToken);
            return deleted is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(deleted);
        })
        .Describe(ApiGroup.Homeworks, "TrashHomework", "Cho bài tập vào thùng rác, tuần sau không còn bị chặn.")
        .RequireAuthorization();
    }

    private static IResult ToProblem(HomeworkResult result, IStringLocalizer<ErrorTexts> texts) => result.Status switch
    {
        HomeworkStatus.Conflict => ApiProblemWriter.ToResult(ApiError.VersionConflict, currentVersion: result.CurrentVersion),
        HomeworkStatus.AlreadyExists => ApiProblemWriter.ToResult(ApiError.HomeworkExists),
        HomeworkStatus.InvalidCriterion => Invalid("criteria", texts["homework.criterion_invalid"]),
        HomeworkStatus.LinkRequired => Invalid("submissionUrl", texts["homework.submission_url_required"]),
        HomeworkStatus.CriteriaNotMet => Invalid("criteria", texts["homework.criteria_not_met"]),
        _ => ApiProblemWriter.ToResult(ApiError.NotFound),
    };

    private static IResult Invalid(string field, string message) =>
        ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]> { [field] = [message] });
}
