using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Accounts;

/// <summary>Chuyển đổi ngôn ngữ và giao diện giữa enum và chuỗi API tại một nơi trong module Accounts.</summary>
public static class UserPreferences
{
    public const int MinDisplayNameLength = 1;
    public const int MaxDisplayNameLength = 50;
    public const short DefaultDailyGoal = 1;
    public const short MinDailyGoal = 1;
    public const short MaxDailyGoal = 3;

    public static bool IsValidDailyGoal(int value) => value is >= MinDailyGoal and <= MaxDailyGoal;

    // Bỏ byte NUL (\0) vì cột varchar của PostgreSQL từ chối ký tự này (lỗi 22021), rồi cắt khoảng trắng hai đầu.
    public static string NormalizeDisplayName(string? raw) =>
        raw is null ? "" : raw.Replace("\0", "", StringComparison.Ordinal).Trim();

    // Đếm theo UTF-16 giống tên lộ trình; số code point Postgres luôn <= Length nên không bao giờ vượt varchar(50).
    public static bool IsValidDisplayName(string normalized) =>
        normalized.Length is >= MinDisplayNameLength and <= MaxDisplayNameLength;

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
