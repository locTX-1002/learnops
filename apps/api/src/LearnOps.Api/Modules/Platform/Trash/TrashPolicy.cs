using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Trash;

/// <summary>Giới hạn, thời hạn và tên loại trên URL của Thùng rác (FR-13, UC-06).</summary>
public static class TrashPolicy
{
    public const int DefaultLimit = 20;
    public const int MaxLimit = 50;

    // 10 giây trên giao diện cộng 5 giây bù độ trễ mạng.
    public static readonly TimeSpan UndoWindow = TimeSpan.FromSeconds(10 + 5);
    public static readonly TimeSpan UndoneLookback = TimeSpan.FromHours(24);
    public static readonly TimeSpan Retention = TimeSpan.FromDays(30);

    public static bool IsUndoExpired(DateTimeOffset deletedAt, DateTimeOffset receivedAt) =>
        receivedAt > deletedAt + UndoWindow;

    // So chuỗi chính xác, không dùng Enum.TryParse vì nó nhận cả số và chữ hoa.
    public static bool TryParseType(string? value, out ActivityEntityType type)
    {
        (var ok, type) = value switch
        {
            "roadmap" => (true, ActivityEntityType.Roadmap),
            "week" => (true, ActivityEntityType.Week),
            "item" => (true, ActivityEntityType.Item),
            "note" => (true, ActivityEntityType.Note),
            "error-log" => (true, ActivityEntityType.ErrorLog),
            "homework" => (true, ActivityEntityType.Homework),
            _ => (false, default),
        };
        return ok;
    }

    public static string FormatType(ActivityEntityType type) => type switch
    {
        ActivityEntityType.Roadmap => "roadmap",
        ActivityEntityType.Week => "week",
        ActivityEntityType.Item => "item",
        ActivityEntityType.Note => "note",
        ActivityEntityType.ErrorLog => "error-log",
        ActivityEntityType.Homework => "homework",
        _ => throw new ArgumentOutOfRangeException(nameof(type), type, null),
    };
}
