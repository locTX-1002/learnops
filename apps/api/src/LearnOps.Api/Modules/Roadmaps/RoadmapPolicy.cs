namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapPolicy
{
    public const int MaxTitleLength = 200;
    public const int MaxWeekNameLength = 100;
    public const int MaxItemDescriptionLength = 10_000;
    public const int MaxResourceUrlLength = 2_000;
    public const int MaxHomeworkTextLength = 10_000;
    public const int MaxHomeworkCriteria = 10;
    public const int MaxCriterionLength = 300;
    public const int UndoWindowSeconds = 10;

    // Bỏ byte NUL (\0) vì cột varchar của PostgreSQL từ chối ký tự này (lỗi 22021).
    public static string NormalizeTitle(string? title) =>
        title is null ? "" : title.Replace("\0", "", StringComparison.Ordinal).Trim();

    // Trường tùy chọn còn rỗng sau khi bỏ NUL và cắt khoảng trắng thì lưu null.
    public static string? NormalizeOptionalText(string? value)
    {
        var normalized = NormalizeTitle(value);
        return normalized.Length == 0 ? null : normalized;
    }

    public static bool ContainsNul(string value) =>
        value.Contains('\0', StringComparison.Ordinal);

    // Chặn các link như http:abc vì Uri.TryCreate vẫn coi là hợp lệ dù thiếu host và dấu //.
    public static bool IsValidResourceUrl(string url)
    {
        if (url.Length is 0 or > MaxResourceUrlLength)
        {
            return false;
        }

        if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        if (url.Any(ch => char.IsWhiteSpace(ch) || char.IsControl(ch)))
        {
            return false;
        }

        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri))
        {
            return false;
        }

        return (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            && !string.IsNullOrWhiteSpace(uri.Host)
            && uri.HostNameType is UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6;
    }

    /// <summary>Mẫu lộ trình (BR-48) và link nộp bài (BR-52) chỉ nhận https.</summary>
    public static bool IsValidHttpsUrl(string url) =>
        url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && IsValidResourceUrl(url);

    // Dùng switch chuỗi chính xác thay vì Enum.TryParse để chặn số ("0"), chữ hoa và khoảng trắng.
    public static bool TryParseItemStatus(string? value, out ItemStatus status)
    {
        switch (value)
        {
            case "todo":
                status = ItemStatus.Todo;
                return true;
            case "in_progress":
                status = ItemStatus.InProgress;
                return true;
            case "done":
                status = ItemStatus.Done;
                return true;
            default:
                status = default;
                return false;
        }
    }

    public static string FormatItemStatus(ItemStatus status) => status switch
    {
        ItemStatus.InProgress => "in_progress",
        ItemStatus.Done => "done",
        _ => "todo",
    };

    public const string StatusStudying = "studying";
    public const string StatusPaused = "paused";
    public const string StatusDone = "done";
    public const string NextStepItem = "item";
    public const string NextStepHomework = "homework";

    /// <summary>Đã xong là 100% và nộp hết bài tập, tính lúc đọc (BR-58). Dấu tạm dừng hiện trước, kể cả khi khóa đã xong.</summary>
    public static string DetermineStatus(DateTimeOffset? pausedAt, int doneCount, int totalCount, bool allHomeworkSubmitted) =>
        pausedAt is not null ? StatusPaused
        : totalCount > 0 && doneCount == totalCount && allHomeworkSubmitted ? StatusDone
        : StatusStudying;
}
