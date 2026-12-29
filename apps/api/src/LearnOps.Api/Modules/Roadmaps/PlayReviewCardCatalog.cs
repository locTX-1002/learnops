using System.Globalization;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Mặt trước và mặt sau của một câu sai trong màn chơi theo một ngôn ngữ (FR-20, BR-64).</summary>
public sealed record PlayReviewCardText(string Prompt, string Answer);

/// <summary>Cặp chữ tiếng Việt và tiếng Anh đi kèm mã câu play_key:question_key.</summary>
public sealed record PlayReviewCardEntry(PlayReviewCardText Vi, PlayReviewCardText En);

/// <summary>Tùy chọn nạp bảng chữ thẻ ôn màn chơi; test có thể thay bảng để kiểm tra lỗi lúc khởi động.</summary>
public sealed class PlayReviewCardOptions
{
    public IReadOnlyDictionary<string, IReadOnlyList<string>>? QuestionKeysByPlay { get; set; }

    public IReadOnlyDictionary<string, PlayReviewCardEntry>? Entries { get; set; }
}

/// <summary>
/// Bảng chữ song ngữ cho thẻ play_mistake (item_plays chỉ lưu mã câu và số lần sai).
/// Kiểm đủ mọi mã câu đã khai báo lúc khởi động để không lộ mã thô khi người học ôn bài.
/// </summary>
public sealed class PlayReviewCardCatalog
{
    public static readonly IReadOnlyDictionary<string, PlayReviewCardEntry> DefaultEntries =
        new Dictionary<string, PlayReviewCardEntry>(StringComparer.Ordinal)
        {
            ["tone-track:ma1"] = new(
                new PlayReviewCardText(
                    "Thanh 1 trong chữ 妈 (mā, nghĩa là \"mẹ\"): bạn đọc đường cao độ thế nào?",
                    "Cao và giữ ngang ở mức 5-5, như ngân một nốt. Chữ 妈 (mā) nghĩa là mẹ."),
                new PlayReviewCardText(
                    "Tone 1 in 妈 (mā, \"mother\"): how does the pitch move?",
                    "High and level (5-5), like holding one note. 妈 (mā) means mother.")),
            ["tone-track:ma2"] = new(
                new PlayReviewCardText(
                    "Thanh 2 trong chữ 麻 (má, nghĩa là \"cây gai\"): bạn đọc đường cao độ thế nào?",
                    "Từ giữa đi lên cao (mức 3-5), như khi bạn hỏi \"hả?\". Chữ 麻 (má) nghĩa là cây gai."),
                new PlayReviewCardText(
                    "Tone 2 in 麻 (má, \"hemp\"): how does the pitch move?",
                    "Rises from the middle to high (3-5), like asking \"huh?\". 麻 (má) means hemp.")),
            ["tone-track:ma3"] = new(
                new PlayReviewCardText(
                    "Thanh 3 trong chữ 马 (mǎ, nghĩa là \"con ngựa\"): bạn đọc đường cao độ thế nào?",
                    "Hạ xuống thấp rồi mới đi lên (mức 2-1-4). Chữ 马 (mǎ) nghĩa là con ngựa."),
                new PlayReviewCardText(
                    "Tone 3 in 马 (mǎ, \"horse\"): how does the pitch move?",
                    "Drops low first, then rises (2-1-4). 马 (mǎ) means horse.")),
            ["tone-track:ma4"] = new(
                new PlayReviewCardText(
                    "Thanh 4 trong chữ 骂 (mà, nghĩa là \"mắng\"): bạn đọc đường cao độ thế nào?",
                    "Từ cao rơi thẳng xuống và dứt khoát (mức 5-1). Chữ 骂 (mà) nghĩa là mắng."),
                new PlayReviewCardText(
                    "Tone 4 in 骂 (mà, \"to scold\"): how does the pitch move?",
                    "Falls sharply from high to low (5-1). 骂 (mà) means to scold.")),
            ["tone-track:ma5"] = new(
                new PlayReviewCardText(
                    "Thanh nhẹ trong chữ 吗 (ma, từ để hỏi cuối câu): bạn đọc thế nào?",
                    "Đọc ngắn và nhẹ, không nhấn cao hay hạ sâu. Chữ 吗 (ma) là từ để hỏi ở cuối câu."),
                new PlayReviewCardText(
                    "Neutral tone in 吗 (ma, question particle): how do you say it?",
                    "Short and light, without a strong rise or fall. 吗 (ma) ends a yes-or-no question.")),
        };

    private readonly IReadOnlyDictionary<string, PlayReviewCardEntry> _entries;

    private PlayReviewCardCatalog(IReadOnlyDictionary<string, PlayReviewCardEntry> entries)
    {
        _entries = entries;
    }

    public static bool TryCreate(
        IReadOnlyDictionary<string, IReadOnlyList<string>> questionKeysByPlay,
        IReadOnlyDictionary<string, PlayReviewCardEntry> entries,
        out PlayReviewCardCatalog? catalog,
        out IReadOnlyList<string> errors)
    {
        var listErrors = new List<string>();
        var expectedSourceKeys = new HashSet<string>(StringComparer.Ordinal);
        var validEntries = new Dictionary<string, PlayReviewCardEntry>(StringComparer.Ordinal);

        foreach (var playKey in PlayPolicy.Keys)
        {
            if (!questionKeysByPlay.ContainsKey(playKey))
            {
                listErrors.Add($"Thiếu khai báo danh sách mã câu cho màn chơi '{playKey}'.");
            }
        }

        foreach (var (playKey, questionKeys) in questionKeysByPlay)
        {
            if (!PlayPolicy.Keys.Contains(playKey, StringComparer.Ordinal))
            {
                listErrors.Add($"Khai báo mã câu cho màn chơi lạ '{playKey}'.");
                continue;
            }

            if (questionKeys is null)
            {
                listErrors.Add($"Danh sách mã câu của màn chơi '{playKey}' bị null.");
                continue;
            }

            var seenQuestions = new HashSet<string>(StringComparer.Ordinal);
            foreach (var questionKey in questionKeys)
            {
                if (string.IsNullOrWhiteSpace(questionKey)
                    || questionKey.Contains('\0', StringComparison.Ordinal)
                    || questionKey.Contains(':', StringComparison.Ordinal))
                {
                    listErrors.Add($"Mã câu '{questionKey}' của màn chơi '{playKey}' không hợp lệ.");
                    continue;
                }

                if (!seenQuestions.Add(questionKey))
                {
                    listErrors.Add($"Mã câu '{playKey}:{questionKey}' bị khai báo trùng.");
                    continue;
                }

                var sourceKey = $"{playKey}:{questionKey}";
                expectedSourceKeys.Add(sourceKey);

                if (!entries.TryGetValue(sourceKey, out var entry) || entry is null)
                {
                    listErrors.Add($"Thiếu chữ thẻ ôn cho mã câu '{sourceKey}'.");
                    continue;
                }

                ValidateText(sourceKey, "vi", entry.Vi, listErrors);
                ValidateText(sourceKey, "en", entry.En, listErrors);
                validEntries[sourceKey] = entry;
            }
        }

        foreach (var sourceKey in entries.Keys)
        {
            if (!expectedSourceKeys.Contains(sourceKey))
            {
                listErrors.Add($"Bảng chữ thẻ ôn chứa mã câu không khai báo '{sourceKey}'.");
            }
        }

        if (listErrors.Count > 0)
        {
            catalog = null;
            errors = listErrors;
            return false;
        }

        catalog = new PlayReviewCardCatalog(validEntries);
        errors = [];
        return true;
    }

    public static PlayReviewCardCatalog Create(PlayReviewCardOptions options)
    {
        var questionKeys = options.QuestionKeysByPlay ?? PlayPolicy.QuestionKeysByPlay;
        var entries = options.Entries ?? DefaultEntries;
        return TryCreate(questionKeys, entries, out var catalog, out var errors)
            ? catalog!
            : throw new OptionsValidationException(nameof(PlayReviewCardOptions), typeof(PlayReviewCardOptions), errors);
    }

    public bool TryGet(string sourceKey, CultureInfo culture, out PlayReviewCardText text)
    {
        if (!_entries.TryGetValue(sourceKey, out var entry))
        {
            text = default!;
            return false;
        }

        text = culture.TwoLetterISOLanguageName.Equals("en", StringComparison.OrdinalIgnoreCase)
            ? entry.En
            : entry.Vi;
        return true;
    }

    private static void ValidateText(string sourceKey, string lang, PlayReviewCardText? text, List<string> errors)
    {
        if (text is null)
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu bản chữ '{lang}'.");
            return;
        }

        if (string.IsNullOrWhiteSpace(text.Prompt) || text.Prompt.Contains('\0', StringComparison.Ordinal))
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu hoặc sai nội dung prompt ({lang}).");
        }

        if (string.IsNullOrWhiteSpace(text.Answer) || text.Answer.Contains('\0', StringComparison.Ordinal))
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu hoặc sai nội dung answer ({lang}).");
        }
    }
}

internal sealed class PlayReviewCardOptionsValidator : IValidateOptions<PlayReviewCardOptions>
{
    public ValidateOptionsResult Validate(string? name, PlayReviewCardOptions options)
    {
        var questionKeys = options.QuestionKeysByPlay ?? PlayPolicy.QuestionKeysByPlay;
        var entries = options.Entries ?? PlayReviewCardCatalog.DefaultEntries;
        return PlayReviewCardCatalog.TryCreate(questionKeys, entries, out _, out var errors)
            ? ValidateOptionsResult.Success
            : ValidateOptionsResult.Fail(errors);
    }
}
