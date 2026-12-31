using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts.Sessions;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.Me;

public static class MeEndpoints
{
    public static void MapMeEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/me", async (
            MeService service,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out _))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var me = await service.GetAsync(userId, cancellationToken);
            return me is null
                ? ApiProblemWriter.ToResult(ApiError.Unauthenticated)
                : Results.Ok(me);
        })
        .Describe(ApiGroup.Account, "GetMyAccount", "Xem thông tin và cài đặt của tài khoản đang đăng nhập.")
        .RequireAuthorization()
        .WithMetadata(new AllowPendingDeletionMetadata());

        endpoints.MapGet("/api/me/sessions", async (
            SessionService sessions,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var currentSessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var items = await sessions.ListActiveAsync(userId, currentSessionId, cancellationToken);
            return Results.Ok(new { items });
        })
        .Describe(ApiGroup.Account, "ListMySessions", "Xem danh sách phiên đang đăng nhập.")
        .RequireAuthorization();

        endpoints.MapDelete("/api/me/sessions/{id:guid}", async (
            Guid id,
            SessionService sessions,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var currentSessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            if (id == currentSessionId)
            {
                return Results.ValidationProblem(
                    new Dictionary<string, string[]> { ["sessionId"] = [texts["me.session_current_cannot_revoke"]] },
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var revoked = await sessions.RevokeRemoteAsync(userId, id, cancellationToken);
            return revoked
                ? Results.NoContent()
                : ApiProblemWriter.ToResult(ApiError.NotFound);
        })
        .Describe(ApiGroup.Account, "RevokeMySession", "Đăng xuất từ xa một phiên khác của tài khoản.")
        .RequireAuthorization();

        endpoints.MapPost("/api/me/sessions/revoke-others", async (
            SessionService sessions,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var currentSessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var revokedCount = await sessions.RevokeOthersAsync(userId, currentSessionId, cancellationToken);
            return Results.Ok(new RevokeOtherSessionsResponse(revokedCount));
        })
        .Describe(ApiGroup.Account, "RevokeOtherSessions", "Đăng xuất mọi phiên khác trừ phiên hiện tại.")
        .RequireAuthorization();

        endpoints.MapGet("/api/me/export", async (
            DataExportService exports,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out _))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var result = await exports.ExportAsync(userId, cancellationToken);
            if (!result.Succeeded)
            {
                if (result.RetryAfterSeconds is { } retryAfter && result.NextExportAt is { } nextExportAt)
                {
                    http.Response.Headers.RetryAfter = retryAfter.ToString(System.Globalization.CultureInfo.InvariantCulture);
                    return ApiProblemWriter.ToResult(
                        ApiError.RateLimited,
                        reason: nextExportAt.ToString("O"),
                        retryAfterSeconds: retryAfter);
                }

                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            return Results.File(result.ArchiveStream!, "application/zip", result.FileName);
        })
        .Describe(ApiGroup.Account, "ExportMyData", "Tải toàn bộ dữ liệu đang hoạt động dạng file zip (1 lần mỗi ngày).")
        .RequireAuthorization();

        endpoints.MapPost("/api/me/delete", async (
            DeleteAccountRequest request,
            AccountDeletionService deletion,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var sessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var result = await deletion.RequestDeletionAsync(
                userId, sessionId, request.Email, http.Connection.RemoteIpAddress, cancellationToken);

            return result.Outcome switch
            {
                AccountDeletionOutcome.Scheduled => Results.Ok(new DeleteAccountResponse("pending_deletion", result.DeletionDueAt!.Value)),
                AccountDeletionOutcome.ReauthRequired => ApiProblemWriter.ToResult(ApiError.ReauthRequired),
                AccountDeletionOutcome.EmailMismatch => Results.ValidationProblem(
                    new Dictionary<string, string[]> { ["email"] = [texts["me.delete_email_mismatch"]] },
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code }),
                _ => ApiProblemWriter.ToResult(ApiError.Unauthenticated),
            };
        })
        .Describe(ApiGroup.Account, "RequestAccountDeletion", "Yêu cầu xóa tài khoản sau 7 ngày chờ và thu hồi mọi phiên.")
        .RequireAuthorization();

        endpoints.MapPost("/api/me/delete/cancel", async (
            AccountDeletionService deletion,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out _))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var cancelled = await deletion.CancelDeletionAsync(userId, cancellationToken);
            return cancelled
                ? Results.Ok(new CancelDeletionResponse("active"))
                : ApiProblemWriter.ToResult(ApiError.NotFound);
        })
        .Describe(ApiGroup.Account, "CancelAccountDeletion", "Hủy yêu cầu xóa tài khoản trong thời gian chờ 7 ngày.")
        .RequireAuthorization()
        .WithMetadata(new AllowPendingDeletionMetadata());

        endpoints.MapPatch("/api/me/preferences", async (
            UpdatePreferencesRequest request,
            MeService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out _))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var errors = ValidatePreferences(request, texts, out var displayName, out var uiLanguage, out var uiTheme, out var dailyGoal);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var updated = await service.UpdatePreferencesAsync(userId, displayName, uiLanguage, uiTheme, dailyGoal, cancellationToken);
            return updated
                ? Results.NoContent()
                : ApiProblemWriter.ToResult(ApiError.Unauthenticated);
        })
        .Describe(ApiGroup.Account, "UpdateMyPreferences", "Đổi ngôn ngữ, nền sáng hoặc tối.")
        .RequireAuthorization();
    }

    private static Dictionary<string, string[]> ValidatePreferences(
        UpdatePreferencesRequest request,
        IStringLocalizer<ErrorTexts> texts,
        out string? displayName,
        out UiLanguage? uiLanguage,
        out UiTheme? uiTheme,
        out short? dailyGoal)
    {
        var errors = new Dictionary<string, string[]>();
        displayName = null;
        uiLanguage = null;
        uiTheme = null;
        dailyGoal = null;

        if (request.DisplayName is null && request.UiLanguage is null && request.UiTheme is null && request.DailyGoal is null)
        {
            errors["preferences"] = [texts["me.preferences_required"]];
            return errors;
        }

        if (request.DisplayName is not null)
        {
            var normalizedDisplayName = UserPreferences.NormalizeDisplayName(request.DisplayName);
            if (UserPreferences.IsValidDisplayName(normalizedDisplayName))
            {
                displayName = normalizedDisplayName;
            }
            else
            {
                errors["displayName"] = [texts["accounts.display_name_length", UserPreferences.MaxDisplayNameLength]];
            }
        }

        if (request.UiLanguage is not null)
        {
            if (UserPreferences.TryParseLanguage(request.UiLanguage, out var parsedLanguage))
            {
                uiLanguage = parsedLanguage;
            }
            else
            {
                errors["uiLanguage"] = [texts["me.ui_language_invalid"]];
            }
        }

        if (request.UiTheme is not null)
        {
            if (UserPreferences.TryParseTheme(request.UiTheme, out var parsedTheme))
            {
                uiTheme = parsedTheme;
            }
            else
            {
                errors["uiTheme"] = [texts["me.ui_theme_invalid"]];
            }
        }

        if (request.DailyGoal is { } goal)
        {
            if (UserPreferences.IsValidDailyGoal(goal))
            {
                dailyGoal = (short)goal;
            }
            else
            {
                errors["dailyGoal"] = [texts["me.daily_goal_invalid"]];
            }
        }

        return errors;
    }
}
