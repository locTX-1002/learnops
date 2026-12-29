using System.Text.RegularExpressions;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Một cặp câu hỏi và đáp án trích từ mục "Thử nhanh" / "Quick check" của bài học.</summary>
public sealed record LessonCheckEntry(string Key, string Prompt, string Answer);

/// <summary>Hàm thuần tách các câu thử nhanh đánh số từ markdown bài học (FR-20, BR-64).</summary>
public static partial class LessonCheckParser
{
    private const int MaxKeyLength = 80;
    private static readonly string[] SectionHeadings = ["# Thử nhanh", "# Quick check"];
    private static readonly string[] AnswerHeaders = ["**Đáp án:**", "**Answers:**"];
    private static readonly string[] TrailingSectionMarkers = ["**Video:**", "**Đọc thêm:**", "**Read more:**", "## "];

    public static IReadOnlyList<LessonCheckEntry> Parse(string? markdown)
    {
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return [];
        }

        var normalized = markdown.Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n');
        var lines = normalized.Split('\n');

        var (sectionStart, sectionEnd) = FindSectionRange(lines);
        if (sectionStart < 0)
        {
            return [];
        }

        var answersHeaderIndex = FindAnswersHeader(lines, sectionStart, sectionEnd);
        if (answersHeaderIndex < 0)
        {
            return [];
        }

        var questions = ParseQuestions(lines, sectionStart, answersHeaderIndex);
        if (questions.Count == 0)
        {
            return [];
        }

        var answers = ParseAnswers(lines, answersHeaderIndex + 1, sectionEnd);
        var entries = new List<LessonCheckEntry>(questions.Count);
        foreach (var (key, prompt) in questions)
        {
            if (key.Length > MaxKeyLength || prompt.Length == 0)
            {
                continue;
            }

            if (answers.TryGetValue(key, out var answer) && answer.Length > 0)
            {
                entries.Add(new LessonCheckEntry(key, prompt, answer));
            }
        }

        return entries;
    }

    private static (int Start, int End) FindSectionRange(string[] lines)
    {
        var fenceLength = 0;
        var sectionStart = -1;

        for (var i = 0; i < lines.Length; i++)
        {
            var line = lines[i];
            if (fenceLength > 0)
            {
                if (IsClosingFence(line, fenceLength))
                {
                    fenceLength = 0;
                }

                continue;
            }

            var openedFence = GetOpeningFenceLength(line);
            if (openedFence > 0)
            {
                fenceLength = openedFence;
                continue;
            }

            var trimmed = line.Trim();
            if (sectionStart < 0)
            {
                if (SectionHeadings.Contains(trimmed, StringComparer.Ordinal))
                {
                    sectionStart = i + 1;
                }
            }
            else if (line.TrimStart().StartsWith("# ", StringComparison.Ordinal))
            {
                return (sectionStart, i);
            }
        }

        return sectionStart < 0 ? (-1, -1) : (sectionStart, lines.Length);
    }

    private static int FindAnswersHeader(string[] lines, int start, int end)
    {
        var fenceLength = 0;

        for (var i = start; i < end; i++)
        {
            var line = lines[i];
            if (fenceLength > 0)
            {
                if (IsClosingFence(line, fenceLength))
                {
                    fenceLength = 0;
                }

                continue;
            }

            var openedFence = GetOpeningFenceLength(line);
            if (openedFence > 0)
            {
                fenceLength = openedFence;
                continue;
            }

            if (AnswerHeaders.Contains(line.Trim(), StringComparer.Ordinal))
            {
                return i;
            }
        }

        return -1;
    }

    private static List<(string Key, string Text)> ParseQuestions(string[] lines, int start, int end)
    {
        var result = new List<(string Key, string Text)>();
        var seenKeys = new HashSet<string>(StringComparer.Ordinal);
        string? currentKey = null;
        var currentLines = new List<string>();
        var fenceLength = 0;

        void FlushCurrent()
        {
            if (currentKey is not null && seenKeys.Add(currentKey))
            {
                result.Add((currentKey, string.Join('\n', currentLines).Trim()));
            }

            currentKey = null;
            currentLines.Clear();
        }

        for (var i = start; i < end; i++)
        {
            var line = lines[i];
            if (fenceLength > 0)
            {
                if (currentKey is not null)
                {
                    currentLines.Add(line);
                }

                if (IsClosingFence(line, fenceLength))
                {
                    fenceLength = 0;
                }

                continue;
            }

            var match = NumberedItemRegex().Match(line);
            if (match.Success)
            {
                FlushCurrent();
                currentKey = match.Groups[1].Value;
                currentLines.Add(match.Groups[2].Value);
                continue;
            }

            var openedFence = GetOpeningFenceLength(line);
            if (openedFence > 0)
            {
                fenceLength = openedFence;
            }

            if (currentKey is not null)
            {
                currentLines.Add(line);
            }
        }

        FlushCurrent();
        return result;
    }

    private static Dictionary<string, string> ParseAnswers(string[] lines, int start, int end)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        string? currentKey = null;
        var currentLines = new List<string>();
        var pendingBlanks = new List<string>();
        var afterBlankLine = false;
        var fenceLength = 0;

        void FlushCurrent()
        {
            if (currentKey is not null)
            {
                result.TryAdd(currentKey, string.Join('\n', currentLines).Trim());
            }

            currentKey = null;
            currentLines.Clear();
            pendingBlanks.Clear();
            afterBlankLine = false;
        }

        for (var i = start; i < end; i++)
        {
            var line = lines[i];
            if (fenceLength > 0)
            {
                if (currentKey is not null)
                {
                    currentLines.Add(line);
                }

                if (IsClosingFence(line, fenceLength))
                {
                    fenceLength = 0;
                }

                continue;
            }

            if (string.IsNullOrWhiteSpace(line))
            {
                if (currentKey is not null)
                {
                    afterBlankLine = true;
                    pendingBlanks.Add(line);
                }

                continue;
            }

            var match = NumberedItemRegex().Match(line);
            if (match.Success)
            {
                FlushCurrent();
                currentKey = match.Groups[1].Value;
                currentLines.Add(match.Groups[2].Value);
                continue;
            }

            if (currentKey is null)
            {
                continue;
            }

            var openedFence = GetOpeningFenceLength(line);
            var trimmedStart = line.TrimStart();

            // Sau dòng trống, chỉ nối tiếp dòng thụt lề hoặc khối code để không nuốt Video / Đọc thêm cuối bài.
            if (afterBlankLine)
            {
                if (line[0] is ' ' or '\t' || openedFence > 0)
                {
                    currentLines.AddRange(pendingBlanks);
                    pendingBlanks.Clear();
                    afterBlankLine = false;
                    currentLines.Add(line);
                    if (openedFence > 0)
                    {
                        fenceLength = openedFence;
                    }

                    continue;
                }

                break;
            }

            if (TrailingSectionMarkers.Any(marker => trimmedStart.StartsWith(marker, StringComparison.Ordinal)))
            {
                break;
            }

            currentLines.Add(line);
            if (openedFence > 0)
            {
                fenceLength = openedFence;
            }
        }

        FlushCurrent();
        return result;
    }

    private static int GetOpeningFenceLength(string line)
    {
        var trimmed = line.TrimStart();
        var count = 0;
        while (count < trimmed.Length && trimmed[count] == '`')
        {
            count++;
        }

        return count >= 3 ? count : 0;
    }

    private static bool IsClosingFence(string line, int openingFenceLength)
    {
        var trimmed = line.Trim();
        if (trimmed.Length < openingFenceLength)
        {
            return false;
        }

        foreach (var ch in trimmed)
        {
            if (ch != '`')
            {
                return false;
            }
        }

        return true;
    }

    [GeneratedRegex(@"^([1-9]\d*)\.\s+(.*)$")]
    private static partial Regex NumberedItemRegex();
}
