using System.Text.RegularExpressions;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Một chỗ hay sai của bài: Lead là lỗi, Detail là giải thích và cách sửa.</summary>
public sealed record LessonPitfall(string Lead, string Detail);

public sealed record LessonRecap(string Intro, IReadOnlyList<LessonPitfall> Pitfalls);

/// <summary>
/// Hàm thuần rút ý chính của bài học để app tự ghi vào Sổ tay: đoạn mở đầu và mục "Những chỗ hay sai".
/// Trả chữ thường, đã bỏ ký hiệu markdown.
/// </summary>
public static partial class LessonRecapParser
{
    private static readonly string[] PitfallHeadings = ["# Những chỗ hay sai", "# Common mistakes"];

    public static LessonRecap Parse(string? markdown)
    {
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return new LessonRecap("", []);
        }

        var lines = markdown.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');
        return new LessonRecap(ReadIntro(lines), ReadPitfalls(lines));
    }

    private static string ReadIntro(string[] lines)
    {
        var paragraph = lines
            .SkipWhile(string.IsNullOrWhiteSpace)
            .TakeWhile(line => !string.IsNullOrWhiteSpace(line))
            .ToList();

        // Bài tự viết có thể mở đầu bằng đề mục, danh sách, bảng hay khối code: không có câu nào để trích.
        return paragraph.Count == 0 || NotProse().IsMatch(paragraph[0]) ? "" : Plain(string.Join(' ', paragraph));
    }

    private static List<LessonPitfall> ReadPitfalls(string[] lines)
    {
        var start = Array.FindIndex(lines, line => PitfallHeadings.Contains(line.Trim(), StringComparer.Ordinal));
        var pitfalls = new List<LessonPitfall>();
        if (start < 0)
        {
            return pitfalls;
        }

        foreach (var line in lines.Skip(start + 1))
        {
            if (line.StartsWith("# ", StringComparison.Ordinal) || line.StartsWith("**", StringComparison.Ordinal))
            {
                break;
            }

            if (PitfallLine().Match(line) is { Success: true } match)
            {
                var lead = Plain(match.Groups["lead"].Value).TrimEnd('.', ':', ' ');
                pitfalls.Add(new LessonPitfall(lead, Plain(match.Groups["detail"].Value).TrimStart(':', '.', ' ')));
            }
        }

        return pitfalls;
    }

    // Trong `code` dấu * là một phần của mã (vd **raw_args), ngoài code thì là ký hiệu in đậm, in nghiêng.
    private static string Plain(string markdown)
    {
        var parts = Link().Replace(markdown, "$1").Split('`');
        for (var i = 0; i < parts.Length; i += 2)
        {
            parts[i] = Emphasis().Replace(parts[i], "");
        }

        return Spaces().Replace(string.Concat(parts), " ").Trim();
    }

    [GeneratedRegex(@"^\s*(#|[-*+]\s|\d+\.\s|\||>|```)")]
    private static partial Regex NotProse();

    [GeneratedRegex(@"^- \*\*(?<lead>(?:`[^`]*`|.)+?)\*\*(?<detail>.*)$")]
    private static partial Regex PitfallLine();

    [GeneratedRegex(@"!?\[([^\]]*)\]\([^)]*\)")]
    private static partial Regex Link();

    [GeneratedRegex(@"(?<=\S)\*+|\*+(?=\S)")]
    private static partial Regex Emphasis();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
}
