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
        .RequireAuthorization();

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

            var errors = ValidatePreferences(request, texts, out var displayName, out var uiLanguage, out var uiTheme);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var updated = await service.UpdatePreferencesAsync(userId, displayName, uiLanguage, uiTheme, cancellationToken);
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
        out UiTheme? uiTheme)
    {
        var errors = new Dictionary<string, string[]>();
        displayName = null;
        uiLanguage = null;
        uiTheme = null;

        if (request.DisplayName is null && request.UiLanguage is null && request.UiTheme is null)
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

        return errors;
    }
}
