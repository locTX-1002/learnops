namespace LearnOps.Api.Modules.Roadmaps;

public static class RoadmapPolicy
{
    public const int MaxTitleLength = 200;

    // Bỏ byte NUL (\0) vì cột varchar của PostgreSQL từ chối ký tự này (lỗi 22021).
    public static string NormalizeTitle(string? title) =>
        title is null ? "" : title.Replace("\0", "", StringComparison.Ordinal).Trim();

    public static string FormatItemStatus(ItemStatus status) => status switch
    {
        ItemStatus.InProgress => "in_progress",
        ItemStatus.Done => "done",
        _ => "todo",
    };
}
