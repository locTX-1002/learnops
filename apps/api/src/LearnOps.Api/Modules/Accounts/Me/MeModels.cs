namespace LearnOps.Api.Modules.Accounts.Me;

public sealed record MeResponse(
    Guid Id,
    string Email,
    string DisplayName,
    string UiLanguage,
    string UiTheme,
    DateTimeOffset CreatedAt,
    string Status = "active",
    DateTimeOffset? DeletionDueAt = null,
    int DailyGoal = UserPreferences.DefaultDailyGoal);

public sealed record UpdatePreferencesRequest(
    string? DisplayName,
    string? UiLanguage,
    string? UiTheme,
    int? DailyGoal = null);

public sealed record RevokeOtherSessionsResponse(int RevokedCount);

public sealed record DeleteAccountRequest(string? Email);

public sealed record DeleteAccountResponse(string Status, DateTimeOffset DeletionDueAt);

public sealed record CancelDeletionResponse(string Status);
