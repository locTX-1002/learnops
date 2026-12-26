using System.Text;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Notes;

public readonly record struct NoteCursor(DateTimeOffset UpdatedAt, Guid Id);

public readonly record struct NoteListPreview(string DisplayTitle, bool HasTitle, string Excerpt);

/// <summary>Quy tắc chuẩn hóa, giới hạn, cắt chữ và con trỏ cho ghi chú (FR-05, BR-25, BR-34).</summary>
public static class NotePolicy
{
    public const int MaxTitleLength = 200;
    public const int MaxContentBytes = 204_800;
    public const int MaxRequestBodyBytes = 2 * 1024 * 1024;
    public const int MaxQueryLength = 200;
    public const int DefaultLimit = 20;
    public const int MaxLimit = 50;
    public const int ContentPreviewChars = 2048;
    public const int MaxExcerptLength = 200;
    public const int MaxCursorLength = UpdatedAtCursorCodec.MaxCursorLength;
    public const int UndoWindowSeconds = 10;

    // Bỏ byte NUL (\0) vì cột varchar/tsvector của PostgreSQL từ chối ký tự này (lỗi 22021).
    public static string? NormalizeTitle(string? title)
    {
        if (title is null)
        {
            return null;
        }

        var cleaned = title.Replace("\0", "", StringComparison.Ordinal).Trim();
        return cleaned.Length == 0 ? null : cleaned;
    }

    public static string? NormalizeQuery(string? query) => FullTextSearch.NormalizeQuery(query);

    public static bool ContainsNullChar(string text) => SafeText.ContainsNullChar(text);

    public static int GetTotalUtf8Bytes(string? normalizedTitle, string contentMd) =>
        Encoding.UTF8.GetByteCount(normalizedTitle ?? "") + Encoding.UTF8.GetByteCount(contentMd);

    public static string TruncateSafe(string text, int maxLength) => SafeText.TruncateSafe(text, maxLength);

    public static string BuildDisplayTitle(string? title, string contentPreview) =>
        BuildListPreview(title, contentPreview).DisplayTitle;

    public static NoteListPreview BuildListPreview(string? title, string contentPreview)
    {
        var hasTitle = !string.IsNullOrEmpty(title);
        var displayTitle = hasTitle ? TruncateSafe(title!, MaxTitleLength) : "";
        var excerptBuilder = new StringBuilder();
        var gotTitle = hasTitle;

        foreach (var rawLine in EnumerateLines(contentPreview))
        {
            if (gotTitle && excerptBuilder.Length >= MaxExcerptLength)
            {
                break;
            }

            var cleaned = CleanMarkdownLine(rawLine);
            if (cleaned.Length == 0)
            {
                continue;
            }

            if (!gotTitle)
            {
                displayTitle = TruncateSafe(cleaned, MaxTitleLength);
                gotTitle = true;
                continue;
            }

            if (excerptBuilder.Length > 0)
            {
                excerptBuilder.Append(' ');
            }

            var remaining = MaxExcerptLength - excerptBuilder.Length + 1;
            if (cleaned.Length <= remaining)
            {
                excerptBuilder.Append(cleaned);
            }
            else
            {
                excerptBuilder.Append(cleaned, 0, remaining);
            }
        }

        var excerpt = excerptBuilder.Length == 0
            ? ""
            : TruncateSafe(excerptBuilder.ToString(), MaxExcerptLength);

        return new NoteListPreview(displayTitle, hasTitle, excerpt);
    }

    public static string EncodeCursor(DateTimeOffset updatedAt, Guid id) =>
        UpdatedAtCursorCodec.Encode(updatedAt, id);

    public static bool TryDecodeCursor(string raw, out NoteCursor cursor)
    {
        if (UpdatedAtCursorCodec.TryDecode(raw, out var decoded))
        {
            cursor = new NoteCursor(decoded.UpdatedAt, decoded.Id);
            return true;
        }

        cursor = default;
        return false;
    }

    private static IEnumerable<string> EnumerateLines(string text)
    {
        var start = 0;
        while (start < text.Length)
        {
            var end = text.IndexOfAny(['\r', '\n'], start);
            if (end < 0)
            {
                yield return text[start..];
                yield break;
            }

            yield return text[start..end];
            start = text[end] == '\r' && end + 1 < text.Length && text[end + 1] == '\n'
                ? end + 2
                : end + 1;
        }
    }

    private static string CleanMarkdownLine(string rawLine)
    {
        var span = rawLine.AsSpan().Trim();
        if (span.IsEmpty)
        {
            return "";
        }

        // Bỏ dòng mở/đóng khối code và đường kẻ ngang markdown.
        if (span.StartsWith("```") || span.StartsWith("~~~") || IsHorizontalRule(span))
        {
            return "";
        }

        span = StripBlockPrefixes(span);
        if (span.IsEmpty)
        {
            return "";
        }

        return CollapseWhitespace(StripInlineMarkdown(span));
    }

    private static bool IsHorizontalRule(ReadOnlySpan<char> line)
    {
        if (line.Length < 3)
        {
            return false;
        }

        char marker = '\0';
        var count = 0;
        foreach (var ch in line)
        {
            if (char.IsWhiteSpace(ch))
            {
                continue;
            }

            if (ch is not ('-' or '*' or '_'))
            {
                return false;
            }

            if (marker == '\0')
            {
                marker = ch;
            }
            else if (ch != marker)
            {
                return false;
            }

            count++;
        }

        return count >= 3;
    }

    private static ReadOnlySpan<char> StripBlockPrefixes(ReadOnlySpan<char> line)
    {
        while (!line.IsEmpty)
        {
            line = line.TrimStart();

            if (line.StartsWith(">"))
            {
                line = line[1..];
                continue;
            }

            if (line.StartsWith("#"))
            {
                var hashes = 0;
                while (hashes < line.Length && line[hashes] == '#')
                {
                    hashes++;
                }

                if (hashes < line.Length && char.IsWhiteSpace(line[hashes]))
                {
                    line = line[hashes..];
                    continue;
                }
            }

            if (line.Length >= 2 && line[0] is '-' or '*' or '+' && char.IsWhiteSpace(line[1]))
            {
                line = line[2..].TrimStart();
                line = StripTaskCheckbox(line);
                continue;
            }

            var digits = 0;
            while (digits < line.Length && char.IsAsciiDigit(line[digits]))
            {
                digits++;
            }

            if (digits > 0 && digits + 1 < line.Length && line[digits] is '.' or ')' && char.IsWhiteSpace(line[digits + 1]))
            {
                line = line[(digits + 2)..].TrimStart();
                line = StripTaskCheckbox(line);
                continue;
            }

            break;
        }

        return line.Trim();
    }

    private static ReadOnlySpan<char> StripTaskCheckbox(ReadOnlySpan<char> line)
    {
        if (line.Length >= 3 && line[0] == '[' && line[1] is ' ' or 'x' or 'X' && line[2] == ']')
        {
            return line[3..].TrimStart();
        }

        return line;
    }

    // Quét tuyến tính O(n) với con trỏ đóng đơn điệu để chuỗi nhiều dấu [ không đóng không thoái hóa O(n^2).
    public static string StripInlineMarkdown(ReadOnlySpan<char> input) =>
        StripInlineMarkdown(input, out _);

    public static string StripInlineMarkdown(ReadOnlySpan<char> input, out long scanSteps)
    {
        var sb = new StringBuilder(Math.Min(input.Length, MaxExcerptLength * 2));
        var i = 0;
        var cachedCloseBracket = -1;
        var cachedCloseParen = -1;
        scanSteps = 0;

        while (i < input.Length)
        {
            scanSteps++;
            var ch = input[i];

            if (ch == '!' && i + 1 < input.Length && input[i + 1] == '[')
            {
                if (TryConsumeLink(input, i + 1, ref cachedCloseBracket, ref cachedCloseParen, ref scanSteps, out var alt, out var nextIndex))
                {
                    sb.Append(alt);
                    i = nextIndex;
                    continue;
                }
            }

            if (ch == '[')
            {
                if (TryConsumeLink(input, i, ref cachedCloseBracket, ref cachedCloseParen, ref scanSteps, out var label, out var nextIndex))
                {
                    sb.Append(label);
                    i = nextIndex;
                    continue;
                }
            }

            if (ch is '`' or '*')
            {
                i++;
                continue;
            }

            if (ch == '~' && i + 1 < input.Length && input[i + 1] == '~')
            {
                i += 2;
                continue;
            }

            if (ch == '_' && i + 1 < input.Length && input[i + 1] == '_')
            {
                i += 2;
                continue;
            }

            sb.Append(ch);
            i++;
        }

        return sb.ToString();
    }

    private static bool TryConsumeLink(
        ReadOnlySpan<char> input,
        int openBracket,
        ref int cachedCloseBracket,
        ref int cachedCloseParen,
        ref long scanSteps,
        out ReadOnlySpan<char> text,
        out int nextIndex)
    {
        text = default;
        nextIndex = openBracket;

        if (cachedCloseBracket <= openBracket)
        {
            var slice = input[(openBracket + 1)..];
            var rel = slice.IndexOf(']');
            scanSteps += rel < 0 ? slice.Length : rel + 1;
            cachedCloseBracket = rel < 0 ? input.Length : openBracket + 1 + rel;
        }

        if (cachedCloseBracket >= input.Length || cachedCloseBracket + 1 >= input.Length || input[cachedCloseBracket + 1] != '(')
        {
            return false;
        }

        var parenSearchStart = cachedCloseBracket + 2;
        if (cachedCloseParen < parenSearchStart)
        {
            var slice = input[parenSearchStart..];
            var relParen = slice.IndexOf(')');
            scanSteps += relParen < 0 ? slice.Length : relParen + 1;
            cachedCloseParen = relParen < 0 ? input.Length : parenSearchStart + relParen;
        }

        if (cachedCloseParen >= input.Length)
        {
            return false;
        }

        text = input.Slice(openBracket + 1, cachedCloseBracket - openBracket - 1);
        nextIndex = cachedCloseParen + 1;
        return true;
    }

    private static string CollapseWhitespace(string input)
    {
        var sb = new StringBuilder(input.Length);
        var prevSpace = true;
        foreach (var ch in input)
        {
            if (char.IsWhiteSpace(ch))
            {
                if (!prevSpace)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }

                continue;
            }

            sb.Append(ch);
            prevSpace = false;
        }

        if (sb.Length > 0 && sb[^1] == ' ')
        {
            sb.Length--;
        }

        return sb.ToString();
    }
}
