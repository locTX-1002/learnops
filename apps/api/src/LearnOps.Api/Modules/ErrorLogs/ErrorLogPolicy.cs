using System.Text;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.ErrorLogs;

public readonly record struct TagNormalizationResult(IReadOnlyList<string> Tags, bool TooMany, bool TooLong);

/// <summary>Quy tắc chuẩn hóa, giới hạn và thoát ký tự cho nhật ký lỗi và tag (FR-04, BR-25, BR-31, BR-35).</summary>
public static class ErrorLogPolicy
{
    public const int MaxContentBytes = 204_800;
    public const int MaxRequestBodyBytes = 2 * 1024 * 1024;
    public const int MaxQueryLength = 200;
    public const int MaxSymptomPreviewLength = 200;
    public const int MaxTagsPerLog = 10;
    public const int MaxTagLength = 30;
    public const int DefaultListLimit = 20;
    public const int MaxListLimit = 50;
    public const int DefaultTagLimit = 10;
    public const int MaxTagLimit = 20;
    public const int UndoWindowSeconds = 10;

    // Bỏ byte NUL (\0) vì cột text/tsvector của PostgreSQL từ chối ký tự này (lỗi 22021).
    public static string? NormalizeSymptom(string? raw)
    {
        if (raw is null)
        {
            return null;
        }

        var cleaned = raw.Replace("\0", "", StringComparison.Ordinal).Trim();
        return cleaned.Length == 0 ? null : cleaned;
    }

    // Markdown giữ nguyên từng byte; chỉ báo lỗi khi chứa NUL và đổi chuỗi rỗng thành null theo spec.
    public static string? NormalizeMarkdown(string? raw, out bool hasNullChar)
    {
        if (raw is null)
        {
            hasNullChar = false;
            return null;
        }

        if (SafeText.ContainsNullChar(raw))
        {
            hasNullChar = true;
            return null;
        }

        hasNullChar = false;
        return raw.Length == 0 ? null : raw;
    }

    public static string? NormalizeTag(string? raw)
    {
        if (raw is null)
        {
            return null;
        }

        var cleaned = raw.Replace("\0", "", StringComparison.Ordinal).Trim().ToLowerInvariant();
        return cleaned.Length == 0 ? null : cleaned;
    }

    // Kiểm trần số lượng và độ dài sau khi đã bỏ NUL, cắt khoảng trắng, hạ chữ thường, bỏ rỗng và gộp trùng (BR-31).
    public static TagNormalizationResult NormalizeTags(IEnumerable<string?> rawTags)
    {
        var unique = new HashSet<string>(StringComparer.Ordinal);
        foreach (var raw in rawTags)
        {
            var normalized = NormalizeTag(raw);
            if (normalized is not null)
            {
                unique.Add(normalized);
            }
        }

        var sorted = unique.OrderBy(t => t, StringComparer.Ordinal).ToArray();
        var tooMany = sorted.Length > MaxTagsPerLog;
        var tooLong = sorted.Any(t => t.Length > MaxTagLength);
        return new TagNormalizationResult(sorted, tooMany, tooLong);
    }

    public static int GetTotalUtf8Bytes(string normalizedSymptom, string? rootCauseMd, string? fixMd) =>
        Encoding.UTF8.GetByteCount(normalizedSymptom)
        + Encoding.UTF8.GetByteCount(rootCauseMd ?? "")
        + Encoding.UTF8.GetByteCount(fixMd ?? "");

    public static string TruncateSymptom(string symptom) =>
        SafeText.TruncateSafe(symptom, MaxSymptomPreviewLength);

    // Thoát '\' trước '%' và '_' để không nhân đôi dấu thoát của hai ký tự đại diện LIKE.
    public static string EscapeLikePrefix(string normalizedPrefix) =>
        normalizedPrefix
            .Replace(@"\", @"\\", StringComparison.Ordinal)
            .Replace("%", @"\%", StringComparison.Ordinal)
            .Replace("_", @"\_", StringComparison.Ordinal);

    // So theo tập hợp (StringComparer.Ordinal), không phụ thuộc thứ tự collation DB trả ra; cả hai bên đã chuẩn hóa và không trùng.
    public static bool HasSameTags(IReadOnlyList<string> currentTags, IReadOnlyList<string> incomingTags)
    {
        if (currentTags.Count != incomingTags.Count)
        {
            return false;
        }

        if (currentTags.Count == 0)
        {
            return true;
        }

        return new HashSet<string>(currentTags, StringComparer.Ordinal).SetEquals(incomingTags);
    }
}
