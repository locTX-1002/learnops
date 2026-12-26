using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using LearnOps.Api.Common.Errors;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Notes;

public static class NoteEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static void MapNoteEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/notes", async (
            NoteService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = new Dictionary<string, string[]>();
            var query = http.Request.Query;

            var normalizedQ = NotePolicy.NormalizeQuery(query["q"].FirstOrDefault());
            if (normalizedQ is not null && normalizedQ.Length > NotePolicy.MaxQueryLength)
            {
                errors["q"] = [texts["note.query_max_length", NotePolicy.MaxQueryLength]];
            }

            var limit = NotePolicy.DefaultLimit;
            var rawLimit = query["limit"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawLimit))
            {
                if (!int.TryParse(rawLimit, NumberStyles.Integer, CultureInfo.InvariantCulture, out limit)
                    || limit < 1
                    || limit > NotePolicy.MaxLimit)
                {
                    errors["limit"] = [texts["note.limit_range"]];
                }
            }

            NoteCursor? cursor = null;
            var rawCursor = query["cursor"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawCursor))
            {
                if (NotePolicy.TryDecodeCursor(rawCursor, out var decoded))
                {
                    cursor = decoded;
                }
                else
                {
                    errors["cursor"] = [texts["note.cursor_invalid"]];
                }
            }

            Guid? itemId = null;
            var rawItemId = query["itemId"].FirstOrDefault();
            if (!string.IsNullOrEmpty(rawItemId))
            {
                if (Guid.TryParse(rawItemId, out var parsedItemId))
                {
                    itemId = parsedItemId;
                }
                else
                {
                    errors["itemId"] = [texts["note.item_id_invalid"]];
                }
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            return Results.Ok(await service.ListAsync(userId, normalizedQ, itemId, limit, cursor, cancellationToken));
        })
        .RequireAuthorization();

        endpoints.MapPost("/api/notes", async (
            NoteService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var read = await ReadJsonWithLimitAsync<CreateNoteRequest>(http, NotePolicy.MaxRequestBodyBytes, cancellationToken);
            if (read.TooLarge)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: NotePolicy.MaxContentBytes);
            }

            if (read.Value is null)
            {
                return ApiProblemWriter.ToResult(ApiError.ValidationFailed);
            }

            var request = read.Value;
            var normalizedTitle = NotePolicy.NormalizeTitle(request.Title);
            var contentMd = request.ContentMd ?? "";

            var errors = new Dictionary<string, string[]>();
            if (normalizedTitle is not null && normalizedTitle.Length > NotePolicy.MaxTitleLength)
            {
                errors["title"] = [texts["note.title_max_length", NotePolicy.MaxTitleLength]];
            }

            if (NotePolicy.ContainsNullChar(contentMd))
            {
                errors["contentMd"] = [texts["note.content_nul_not_allowed"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            // Kiểm 200 KB UTF-8 trước khi mở transaction hay đọc DB (TC-172).
            if (NotePolicy.GetTotalUtf8Bytes(normalizedTitle, contentMd) > NotePolicy.MaxContentBytes)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: NotePolicy.MaxContentBytes);
            }

            var result = await service.CreateAsync(userId, normalizedTitle, contentMd, request.ItemId, cancellationToken);
            return result switch
            {
                CreateNoteResult.Created created => Results.Created($"/api/notes/{created.Response.Id}", created.Response),
                _ => ValidationResult(new Dictionary<string, string[]> { ["itemId"] = [texts["note.item_not_found"]] }),
            };
        })
        .RequireAuthorization();

        endpoints.MapGet("/api/notes/{id:guid}", async (
            Guid id,
            NoteService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var note = await service.GetAsync(userId, id, cancellationToken);
            return note is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(note);
        })
        .RequireAuthorization();

        endpoints.MapPut("/api/notes/{id:guid}", async (
            Guid id,
            NoteService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var read = await ReadJsonWithLimitAsync<SaveNoteRequest>(http, NotePolicy.MaxRequestBodyBytes, cancellationToken);
            if (read.TooLarge)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: NotePolicy.MaxContentBytes);
            }

            if (read.Value is null)
            {
                return ApiProblemWriter.ToResult(ApiError.ValidationFailed);
            }

            var request = read.Value;
            var normalizedTitle = NotePolicy.NormalizeTitle(request.Title);
            var errors = new Dictionary<string, string[]>();

            if (normalizedTitle is not null && normalizedTitle.Length > NotePolicy.MaxTitleLength)
            {
                errors["title"] = [texts["note.title_max_length", NotePolicy.MaxTitleLength]];
            }

            if (request.ContentMd is null)
            {
                errors["contentMd"] = [texts["note.content_required"]];
            }
            else if (NotePolicy.ContainsNullChar(request.ContentMd))
            {
                errors["contentMd"] = [texts["note.content_nul_not_allowed"]];
            }

            if (request.Version is null or < 0)
            {
                errors["version"] = [texts["note.version_invalid"]];
            }

            if (errors.Count > 0)
            {
                return ValidationResult(errors);
            }

            if (NotePolicy.GetTotalUtf8Bytes(normalizedTitle, request.ContentMd!) > NotePolicy.MaxContentBytes)
            {
                return ApiProblemWriter.ToResult(ApiError.PayloadTooLarge, limitBytes: NotePolicy.MaxContentBytes);
            }

            var result = await service.SaveAsync(
                userId,
                id,
                normalizedTitle,
                request.ContentMd!,
                request.ItemId,
                request.Version!.Value,
                request.Overwrite,
                cancellationToken);

            return result switch
            {
                SaveNoteResult.Saved saved => Results.Ok(saved.Response),
                SaveNoteResult.Conflict conflict => ApiProblemWriter.ToResult(
                    ApiError.VersionConflict,
                    currentVersion: conflict.CurrentVersion,
                    server: conflict.Server),
                _ => ApiProblemWriter.ToResult(ApiError.NotFound),
            };
        })
        .RequireAuthorization();

        endpoints.MapDelete("/api/notes/{id:guid}", async (
            Guid id,
            NoteService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!TryGetUserId(http.User, out var userId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var deleted = await service.DeleteAsync(userId, id, cancellationToken);
            return deleted is null ? ApiProblemWriter.ToResult(ApiError.NotFound) : Results.Ok(deleted);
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

    // Cho phép body JSON tới 2 MB để 200 KB nội dung có nhiều ký tự thoát (\uXXXX) vẫn gửi được (TC-172).
    private static async Task<ReadJsonResult<T>> ReadJsonWithLimitAsync<T>(
        HttpContext http, int maxBodyBytes, CancellationToken cancellationToken) where T : class
    {
        var bodySizeFeature = http.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (bodySizeFeature is { IsReadOnly: false })
        {
            bodySizeFeature.MaxRequestBodySize = maxBodyBytes;
        }

        if (http.Request.ContentLength is > 0 && http.Request.ContentLength > maxBodyBytes)
        {
            return new ReadJsonResult<T>(null, TooLarge: true);
        }

        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        var totalRead = 0;

        try
        {
            while (true)
            {
                var read = await http.Request.Body.ReadAsync(chunk, cancellationToken);
                if (read == 0)
                {
                    break;
                }

                totalRead += read;
                if (totalRead > maxBodyBytes)
                {
                    return new ReadJsonResult<T>(null, TooLarge: true);
                }

                buffer.Write(chunk, 0, read);
            }
        }
        catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            // Kestrel ném 413 khi luồng chunked vượt MaxRequestBodySize trước khi vòng đọc cộng đủ byte.
            return new ReadJsonResult<T>(null, TooLarge: true);
        }

        if (totalRead == 0)
        {
            return new ReadJsonResult<T>(null, TooLarge: false);
        }

        try
        {
            var value = JsonSerializer.Deserialize<T>(buffer.GetBuffer().AsSpan(0, totalRead), JsonOptions);
            return new ReadJsonResult<T>(value, TooLarge: false);
        }
        catch (JsonException)
        {
            return new ReadJsonResult<T>(null, TooLarge: false);
        }
    }

    private static IResult ValidationResult(IDictionary<string, string[]> errors) =>
        Results.ValidationProblem(
            errors,
            statusCode: ApiError.ValidationFailed.Status,
            extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });

    private readonly record struct ReadJsonResult<T>(T? Value, bool TooLarge) where T : class;
}
