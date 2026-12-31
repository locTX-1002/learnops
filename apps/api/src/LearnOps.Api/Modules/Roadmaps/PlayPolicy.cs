using System.Text.Json;
using System.Text.RegularExpressions;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Danh sách màn chơi và giới hạn dữ liệu của một lượt chơi (BR-60 đến BR-63).</summary>
public static partial class PlayPolicy
{
    public const int MaxKeyLength = 40;
    public const int MaxResults = 40;
    public const int MaxMisses = 99;
    public const int MaxTrackPoints = 400;
    public const int MaxTrackHeight = 100;
    public const int KeptPlaysPerItem = 20;

    public const string ToneTrack = "tone-track";
    public const string ErdStations = "erd-stations";
    public const string BugHunt = "bug-hunt";
    public const string HttpMicroscope = "http-microscope";
    public const string LoadBalancer = "load-balancer";
    public const string PromptLab = "prompt-lab";
    public const string MinimalPairs = "minimal-pairs";
    public const string KanaMatch = "kana-match";
    public const string ToneSandhi = "tone-sandhi";
    public const string StrokeRace = "stroke-race";
    public const string ShadowingBeat = "shadowing-beat";
    public const string SentenceSwitchyard = "sentence-switchyard";
    public const string GitConflict = "git-conflict";
    public const string SqlOptimizer = "sql-optimizer";
    public const string CiDomino = "ci-domino";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>Mã mà web có màn chơi tương ứng; khóa mẫu ghi mã khác thì API không khởi động.</summary>
    public static readonly IReadOnlyList<string> Keys =
    [
        ToneTrack,
        ErdStations,
        BugHunt,
        HttpMicroscope,
        LoadBalancer,
        PromptLab,
        MinimalPairs,
        KanaMatch,
        ToneSandhi,
        StrokeRace,
        ShadowingBeat,
        SentenceSwitchyard,
        GitConflict,
        SqlOptimizer,
        CiDomino,
    ];

    /// <summary>Các mã câu đã chốt của từng màn chơi; màn chưa code giao diện để rỗng tới khi chốt mã câu.</summary>
    public static readonly IReadOnlyDictionary<string, IReadOnlyList<string>> QuestionKeysByPlay =
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
        {
            [ToneTrack] = ["ma1", "ma2", "ma3", "ma4", "ma5"],
            [ErdStations] = ["fk-many-side", "many-to-many-junction", "on-delete-policy", "library-recall"],
            [BugHunt] = ["idor-missing-owner", "efcore-n-plus-one", "sql-string-interp", "docker-cache-bust", "react-stale-fetch"],
            [HttpMicroscope] = ["valid-201", "invalid-400", "expired-401", "conflict-409"],
            [LoadBalancer] = ["round-robin-split", "redis-cache-shield", "db-index-boost", "rate-limit-guard"],
            [PromptLab] = ["indirect-hidden-comment", "delimiter-breakout", "tool-param-injection", "rag-poison-citation", "over-privileged-agent"],
            [MinimalPairs] = ["ship-sheep", "live-leave", "bat-bet", "light-right", "think-sink", "full-fool"],
            [KanaMatch] = ["shi-tsu", "so-n", "nu-me", "ne-re", "a-o", "ka-ga"],
            [ToneSandhi] = ["ni-hao", "bu-dui", "yi-ge", "yi-tian", "hen-hao"],
            [StrokeRace] = ["hanzi-ri", "hanzi-ben", "hanzi-shui", "kana-shi", "kana-tsu", "kana-so"],
            [ShadowingBeat] = ["daily-morning", "daily-commute", "daily-standup", "daily-coffee", "daily-wrap"],
            [SentenceSwitchyard] = ["ja-intro-wa", "ja-cafe-de", "ja-book-wo", "zh-today-study", "en-train-leaves"],
            [GitConflict] = ["config-port-merge", "migration-order", "auth-middleware-keep-both", "env-secret-strip"],
            [SqlOptimizer] = ["add-fk-index", "fix-n-plus-one-include", "use-as-no-tracking", "sargable-date-range"],
            [CiDomino] = ["stage-lint-first", "stage-test-before-build", "stage-scan-before-deploy", "stage-fail-fast-gate"],
        };

    public static IReadOnlyList<PlayResult>? ParseResults(IReadOnlyList<PlayResultRequest?>? results)
    {
        if (results is null || results.Count is 0 or > MaxResults)
        {
            return null;
        }

        var parsed = new List<PlayResult>(results.Count);
        foreach (var result in results)
        {
            if (result?.Key is not { Length: > 0 and <= MaxKeyLength } key
                || !KeyRegex().IsMatch(key)
                || result.Misses is not (>= 0 and <= MaxMisses)
                || parsed.Any(p => p.Key == key))
            {
                return null;
            }

            parsed.Add(new PlayResult(key, result.Misses.Value));
        }

        return parsed;
    }

    public static bool IsValidTrack(IReadOnlyList<int>? track) =>
        track is null || (track.Count is >= 2 and <= MaxTrackPoints && track.All(h => h is >= 0 and <= MaxTrackHeight));

    public static string Serialize(IReadOnlyList<PlayResult> results) => JsonSerializer.Serialize(results, JsonOptions);

    public static PlayResponse ToResponse(ItemPlay play) => new(
        play.Id,
        play.PlayKey,
        JsonSerializer.Deserialize<List<PlayResult>>(play.Results, JsonOptions) ?? [],
        play.Track,
        play.FinishedAt);

    // \z thay cho $ vì $ vẫn khớp khi chuỗi có xuống dòng ở cuối.
    [GeneratedRegex(@"^[a-z0-9]+(?:-[a-z0-9]+)*\z")]
    private static partial Regex KeyRegex();
}
