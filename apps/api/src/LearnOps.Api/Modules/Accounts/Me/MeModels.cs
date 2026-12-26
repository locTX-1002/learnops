namespace LearnOps.Api.Modules.Accounts.Me;

public sealed record MeResponse(
    Guid Id,
    string Email,
    string DisplayName,
    string UiLanguage,
    string UiTheme,
    DateTimeOffset CreatedAt);

public sealed record UpdatePreferencesRequest(
    string? DisplayName,
    string? UiLanguage,
    string? UiTheme);
