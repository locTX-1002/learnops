namespace LearnOps.Api.Modules.Review;

/// <summary>Quy tắc và giới hạn đã chốt cho hệ thống ôn thẻ FSRS-5 (FR-20, Vòng 35).</summary>
public static class ReviewPolicy
{
    public const int DefaultLimit = 5;
    public const int MinLimit = 1;
    public const int MaxLimit = 50;
    public const int DailyNewLimit = 10;
    public const int MaxSourceKeyLength = 80;

    public const string ErrorLogSource = "error_log";
    public const string AiQuestionSource = "ai_question";
    public const string PlayMistakeSource = "play_mistake";
    public const string LessonCheckSource = "lesson_check";

    // BR-44 & BR-65: ngày học và hạn mức thẻ mới đặt lại theo giờ Việt Nam (UTC+7), DB luôn lưu UTC.
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public static DateTimeOffset GetVietnamDayStartUtc(DateTimeOffset utcNow)
    {
        var vietnamNow = utcNow.ToOffset(VietnamOffset);
        var startOfTodayVietnam = new DateTimeOffset(
            vietnamNow.Year, vietnamNow.Month, vietnamNow.Day, 0, 0, 0, VietnamOffset);
        return startOfTodayVietnam.ToUniversalTime();
    }

    public static ReviewSourceType? ParseSourceType(string? value) => value switch
    {
        ErrorLogSource => ReviewSourceType.ErrorLog,
        AiQuestionSource => ReviewSourceType.AiQuestion,
        PlayMistakeSource => ReviewSourceType.PlayMistake,
        LessonCheckSource => ReviewSourceType.LessonCheck,
        _ => null,
    };

    public static string FormatSourceType(ReviewSourceType sourceType) => sourceType switch
    {
        ReviewSourceType.ErrorLog => ErrorLogSource,
        ReviewSourceType.AiQuestion => AiQuestionSource,
        ReviewSourceType.PlayMistake => PlayMistakeSource,
        ReviewSourceType.LessonCheck => LessonCheckSource,
        _ => throw new ArgumentOutOfRangeException(nameof(sourceType), sourceType, null),
    };

    public static string FormatState(ReviewCardState state) => state switch
    {
        ReviewCardState.New => "new",
        ReviewCardState.Learning => "learning",
        ReviewCardState.Review => "review",
        ReviewCardState.Relearning => "relearning",
        _ => throw new ArgumentOutOfRangeException(nameof(state), state, null),
    };

    public static bool IsSourceKeyValid(ReviewSourceType sourceType, string? sourceKey)
    {
        if (sourceKey is null || sourceKey.Length > MaxSourceKeyLength || sourceKey.Contains('\0', StringComparison.Ordinal))
        {
            return false;
        }

        return sourceType switch
        {
            ReviewSourceType.ErrorLog or ReviewSourceType.AiQuestion => sourceKey.Length == 0,
            ReviewSourceType.PlayMistake => IsPlayMistakeKey(sourceKey),
            ReviewSourceType.LessonCheck => sourceKey.Length > 0 && !sourceKey.Any(char.IsWhiteSpace),
            _ => false,
        };
    }

    private static bool IsPlayMistakeKey(string sourceKey)
    {
        var sep = sourceKey.IndexOf(':', StringComparison.Ordinal);
        return sep > 0
            && sep < sourceKey.Length - 1
            && sourceKey.IndexOf(':', sep + 1) < 0
            && !sourceKey.Any(char.IsWhiteSpace);
    }
}
