namespace LearnOps.Api.Common;

/// <summary>Tiện ích xử lý chuỗi an toàn cho PostgreSQL và UTF-16.</summary>
public static class SafeText
{
    public static bool ContainsNullChar(string text) => text.Contains('\0', StringComparison.Ordinal);

    // Tránh tách đôi cặp surrogate UTF-16 khi emoji nằm ngay ranh giới cắt.
    public static string TruncateSafe(string text, int maxLength)
    {
        if (text.Length <= maxLength)
        {
            return text.Length > 0 && char.IsHighSurrogate(text[^1]) ? text[..^1] : text;
        }

        var cut = maxLength;
        if (cut > 0 && char.IsHighSurrogate(text[cut - 1]))
        {
            cut--;
        }

        return text[..cut];
    }
}
