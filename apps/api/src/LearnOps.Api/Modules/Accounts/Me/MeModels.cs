using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Accounts.Me;

public sealed record MeResponse(
    Guid Id,
    string Email,
    string UiLanguage,
    string UiTheme,
    DateTimeOffset CreatedAt);

public sealed record UpdatePreferencesRequest(
    string? UiLanguage,
    string? UiTheme);

public static class MePreferenceValues
{
    public static string FormatLanguage(UiLanguage language) => language switch
    {
        UiLanguage.Vi => "vi",
        UiLanguage.En => "en",
        _ => throw new ArgumentOutOfRangeException(nameof(language), language, "Ngôn ngữ giao diện không hợp lệ."),
    };

    public static string FormatTheme(UiTheme theme) => theme switch
    {
        UiTheme.Light => "light",
        UiTheme.Dark => "dark",
        UiTheme.System => "system",
        _ => throw new ArgumentOutOfRangeException(nameof(theme), theme, "Giao diện sáng/tối không hợp lệ."),
    };

    // Dùng switch chuỗi chính xác thay vì Enum.TryParse để chặn số ("0"), chữ hoa và ký tự thừa.
    public static bool TryParseLanguage(string raw, out UiLanguage language)
    {
        switch (raw)
        {
            case "vi":
                language = UiLanguage.Vi;
                return true;
            case "en":
                language = UiLanguage.En;
                return true;
            default:
                language = default;
                return false;
        }
    }

    // Dùng switch chuỗi chính xác thay vì Enum.TryParse để chặn số ("0"), chữ hoa và ký tự thừa.
    public static bool TryParseTheme(string raw, out UiTheme theme)
    {
        switch (raw)
        {
            case "light":
                theme = UiTheme.Light;
                return true;
            case "dark":
                theme = UiTheme.Dark;
                return true;
            case "system":
                theme = UiTheme.System;
                return true;
            default:
                theme = default;
                return false;
        }
    }
}
