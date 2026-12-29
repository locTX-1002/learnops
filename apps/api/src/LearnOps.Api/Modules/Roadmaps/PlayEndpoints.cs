using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Lưu lượt chơi của bài học (FR-19). Lượt mới nhất trả kèm chi tiết mục học.</summary>
public static class PlayEndpoints
{
    public static void MapPlayEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPut("/api/items/{id:guid}/plays/{playId:guid}", async (
            Guid id,
            Guid playId,
            SavePlayRequest request,
            PlayService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var results = PlayPolicy.ParseResults(request.Results);
            if (results is null)
            {
                errors["results"] = [texts["play.results_invalid", PlayPolicy.MaxResults]];
            }

            if (!PlayPolicy.IsValidTrack(request.Track))
            {
                errors["track"] = [texts["play.track_invalid", PlayPolicy.MaxTrackPoints, PlayPolicy.MaxTrackHeight]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var play = await service.SaveAsync(userId, id, playId, results!, request.Track, cancellationToken);
            return play is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(play);
        })
        .Describe(ApiGroup.Roadmaps, "SavePlay", "Lưu kết quả và đường ray của một lượt chơi.")
        .RequireAuthorization();
    }
}
