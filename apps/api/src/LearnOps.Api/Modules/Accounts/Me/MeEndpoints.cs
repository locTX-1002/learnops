using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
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

            var errors = ValidatePreferences(request, texts, out var uiLanguage, out var uiTheme);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var updated = await service.UpdatePreferencesAsync(userId, uiLanguage, uiTheme, cancellationToken);
            return updated
                ? Results.NoContent()
                : ApiProblemWriter.ToResult(ApiError.Unauthenticated);
        })
        .RequireAuthorization();
    }

    private static Dictionary<string, string[]> ValidatePreferences(
        UpdatePreferencesRequest request,
        IStringLocalizer<ErrorTexts> texts,
        out UiLanguage? uiLanguage,
        out UiTheme? uiTheme)
    {
        var errors = new Dictionary<string, string[]>();
        uiLanguage = null;
        uiTheme = null;

        if (request.UiLanguage is null && request.UiTheme is null)
        {
            errors["preferences"] = [texts["me.preferences_required"]];
            return errors;
        }

        if (request.UiLanguage is not null)
        {
            if (MePreferenceValues.TryParseLanguage(request.UiLanguage, out var parsedLanguage))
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
            if (MePreferenceValues.TryParseTheme(request.UiTheme, out var parsedTheme))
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
