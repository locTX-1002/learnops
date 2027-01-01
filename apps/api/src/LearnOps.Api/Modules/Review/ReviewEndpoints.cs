using System.Globalization;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Common.Time;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Review;

/// <summary>Hai endpoint ôn thẻ FSRS-5: #69 GET /api/review/due và #70 POST /api/review/grade (FR-20).</summary>
public static class ReviewEndpoints
{
    private const int MaxGradeBodyBytes = 4096;

    public static void MapReviewEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/review/due", async (
            ReviewService service,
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

            var limit = ReviewPolicy.DefaultLimit;
            var rawLimit = query["limit"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawLimit)
                && (!int.TryParse(rawLimit, NumberStyles.Integer, CultureInfo.InvariantCulture, out limit)
                    || limit is < ReviewPolicy.MinLimit or > ReviewPolicy.MaxLimit))
            {
                errors["limit"] = [texts["review.limit_invalid"]];
            }

            ReviewSourceType? sourceType = null;
            var rawSourceType = query["sourceType"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawSourceType))
            {
                sourceType = ReviewPolicy.ParseSourceType(rawSourceType);
                if (sourceType is null)
                {
                    errors["sourceType"] = [texts["review.source_type_invalid"]];
                }
            }

            Guid? noteId = null;
            var rawNoteId = query["noteId"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawNoteId))
            {
                if (Guid.TryParse(rawNoteId, out var parsedNoteId))
                {
                    noteId = parsedNoteId;
                }
                else
                {
                    errors["noteId"] = [texts["review.note_id_invalid"]];
                }
            }

            Guid? roadmapId = null;
            var rawRoadmapId = query["roadmapId"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawRoadmapId))
            {
                if (Guid.TryParse(rawRoadmapId, out var parsedRoadmapId))
                {
                    roadmapId = parsedRoadmapId;
                }
                else
                {
                    errors["roadmapId"] = [texts["review.roadmap_id_invalid"]];
                }
            }

            if (!TryGetZone(query, out var zone))
            {
                errors["tz"] = [texts["today.timezone_invalid"]];
            }

            if (noteId is not null && sourceType is not null && sourceType != ReviewSourceType.AiQuestion)
            {
                errors["noteId"] = [texts["review.note_id_conflict"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var response = await service.GetDueAsync(userId, limit, sourceType, noteId, roadmapId, zone, cancellationToken);
            return Results.Ok(response);
        })
        .Describe(ApiGroup.Review, "ListDueReviewCards", "Lấy hàng đợi thẻ đến hạn và thẻ mới.")
        .RequireAuthorization();

        endpoints.MapPost("/api/review/grade", async (
            ReviewService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!http.User.TryGetUserId(out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var read = await JsonBodyReader.ReadWithLimitAsync<GradeReviewRequest>(http, MaxGradeBodyBytes, cancellationToken);
            if (read.TooLarge)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge);
            }

            if (read.Value is null)
            {
                return ApiProblemWriter.ToResult(ApiError.ValidationFailed);
            }

            var req = read.Value;
            var errors = new Dictionary<string, string[]>();

            var sourceType = ReviewPolicy.ParseSourceType(req.SourceType);
            if (sourceType is null)
            {
                errors["sourceType"] = [texts["review.source_type_invalid"]];
            }

            if (req.SourceId is null || req.SourceId == Guid.Empty)
            {
                errors["sourceId"] = [texts["review.source_key_invalid"]];
            }

            if (sourceType is not null && !ReviewPolicy.IsSourceKeyValid(sourceType.Value, req.SourceKey))
            {
                errors["sourceKey"] = [texts["review.source_key_invalid"]];
            }

            if (req.Rating is not (>= 1 and <= 4))
            {
                errors["rating"] = [texts["review.rating_invalid"]];
            }

            if (!TryGetZone(http.Request.Query, out var zone))
            {
                errors["tz"] = [texts["today.timezone_invalid"]];
            }

            if (req.Version is < 0)
            {
                errors["version"] = [texts["review.version_invalid"]];
            }

            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var command = new GradeReviewCommand(
                sourceType!.Value,
                req.SourceId!.Value,
                req.SourceKey!,
                req.Rating!.Value,
                req.Version);

            var outcome = await service.GradeAsync(userId, command, zone, cancellationToken);
            return outcome.Status switch
            {
                ReviewGradeStatus.NotFound => ApiProblemWriter.ToResult(ApiError.NotFound),
                ReviewGradeStatus.Conflict => ApiProblemWriter.ToResult(ApiError.VersionConflict),
                _ => Results.Ok(outcome.Response),
            };
        })
        .Describe(ApiGroup.Review, "GradeReviewCard", "Chấm 1 thẻ và cập nhật lịch FSRS-5.")
        .RequireAuthorization();
    }

    /// <summary>Không gửi tz thì dùng giờ Việt Nam, để bản web cũ vẫn chạy trong lúc deploy.</summary>
    private static bool TryGetZone(IQueryCollection query, out TimeZoneInfo zone)
    {
        var raw = query["tz"].FirstOrDefault();
        return StudyDay.TryParseIanaTimeZone(string.IsNullOrEmpty(raw) ? StudyDay.DefaultTimezone : raw, out zone, out _);
    }
}
