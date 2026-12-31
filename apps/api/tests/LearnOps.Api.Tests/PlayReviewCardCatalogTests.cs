using System.Globalization;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// FR-20, BR-64: kiểm bảng chữ song ngữ cho thẻ play_mistake lúc khởi động (không cần Docker).
public sealed class PlayReviewCardCatalogTests
{
    [Fact]
    public void Bang_chu_mac_dinh_hop_le_va_du_song_ngu_cho_man_4_thanh()
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();

        var catalog = provider.GetRequiredService<PlayReviewCardCatalog>();
        var vi = new CultureInfo("vi");
        var en = new CultureInfo("en");
        var fr = new CultureInfo("fr");

        foreach (var key in PlayPolicy.QuestionKeysByPlay[PlayPolicy.ToneTrack])
        {
            var sourceKey = $"{PlayPolicy.ToneTrack}:{key}";
            Assert.True(catalog.TryGet(sourceKey, vi, out var viText));
            Assert.True(catalog.TryGet(sourceKey, en, out var enText));
            Assert.True(catalog.TryGet(sourceKey, fr, out var frText));

            Assert.False(string.IsNullOrWhiteSpace(viText.Prompt));
            Assert.False(string.IsNullOrWhiteSpace(viText.Answer));
            Assert.False(string.IsNullOrWhiteSpace(enText.Prompt));
            Assert.False(string.IsNullOrWhiteSpace(enText.Answer));
            Assert.NotEqual(viText.Prompt, enText.Prompt);
            Assert.NotEqual(viText.Answer, enText.Answer);
            // Ngôn ngữ khác en rơi về tiếng Việt.
            Assert.Equal(viText, frText);
        }

        Assert.False(catalog.TryGet("tone-track:unknown", vi, out _));
        Assert.False(catalog.TryGet("other:ma1", en, out _));
    }

    [Fact]
    public void Thieu_ma_cau_hoac_thieu_chu_vi_en_chan_luc_khoi_dong()
    {
        var missingEntry = new Dictionary<string, PlayReviewCardEntry>(PlayReviewCardCatalog.DefaultEntries, StringComparer.Ordinal);
        missingEntry.Remove("tone-track:ma3");
        AssertStartupFails(PlayPolicy.QuestionKeysByPlay, missingEntry, "tone-track:ma3");

        var blankEn = new Dictionary<string, PlayReviewCardEntry>(PlayReviewCardCatalog.DefaultEntries, StringComparer.Ordinal)
        {
            ["tone-track:ma2"] = PlayReviewCardCatalog.DefaultEntries["tone-track:ma2"] with
            {
                En = new PlayReviewCardText("   ", "Valid answer"),
            },
        };
        AssertStartupFails(PlayPolicy.QuestionKeysByPlay, blankEn, "tone-track:ma2");

        var blankVi = new Dictionary<string, PlayReviewCardEntry>(PlayReviewCardCatalog.DefaultEntries, StringComparer.Ordinal)
        {
            ["tone-track:ma1"] = PlayReviewCardCatalog.DefaultEntries["tone-track:ma1"] with
            {
                Vi = new PlayReviewCardText("Câu hỏi", ""),
            },
        };
        AssertStartupFails(PlayPolicy.QuestionKeysByPlay, blankVi, "tone-track:ma1");

        var unknownPlay = new Dictionary<string, IReadOnlyList<string>>(PlayPolicy.QuestionKeysByPlay, StringComparer.Ordinal)
        {
            ["unknown-play"] = ["q1"],
        };
        AssertStartupFails(unknownPlay, PlayReviewCardCatalog.DefaultEntries, "unknown-play");
    }

    [Fact]
    public void Bang_chu_du_ma_la_hoac_thieu_khai_bao_man_choi_chan_luc_khoi_dong()
    {
        var missingPlay = new Dictionary<string, IReadOnlyList<string>>(PlayPolicy.QuestionKeysByPlay, StringComparer.Ordinal);
        missingPlay.Remove(PlayPolicy.ErdStations);
        AssertStartupFails(missingPlay, PlayReviewCardCatalog.DefaultEntries, PlayPolicy.ErdStations);

        var extraEntry = new Dictionary<string, PlayReviewCardEntry>(PlayReviewCardCatalog.DefaultEntries, StringComparer.Ordinal)
        {
            ["tone-track:ma9"] = new(
                new PlayReviewCardText("Câu hỏi", "Trả lời"),
                new PlayReviewCardText("Question", "Answer")),
        };
        AssertStartupFails(PlayPolicy.QuestionKeysByPlay, extraEntry, "tone-track:ma9");
    }

    [Fact]
    public void Bang_chu_mac_dinh_du_song_ngu_cho_ca_3_man_ngon_ngu_moi()
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();

        var catalog = provider.GetRequiredService<PlayReviewCardCatalog>();
        var vi = new CultureInfo("vi");
        var en = new CultureInfo("en");

        Assert.Equal(15, PlayPolicy.Keys.Count);
        Assert.Equal(["ship-sheep", "live-leave", "bat-bet", "light-right", "think-sink", "full-fool"], PlayPolicy.QuestionKeysByPlay[PlayPolicy.MinimalPairs]);
        Assert.Equal(["shi-tsu", "so-n", "nu-me", "ne-re", "a-o", "ka-ga"], PlayPolicy.QuestionKeysByPlay[PlayPolicy.KanaMatch]);
        Assert.Equal(["ni-hao", "bu-dui", "yi-ge", "yi-tian", "hen-hao"], PlayPolicy.QuestionKeysByPlay[PlayPolicy.ToneSandhi]);

        foreach (var playKey in new[] { PlayPolicy.MinimalPairs, PlayPolicy.KanaMatch, PlayPolicy.ToneSandhi })
        {
            Assert.Contains(playKey, PlayPolicy.Keys);
            foreach (var key in PlayPolicy.QuestionKeysByPlay[playKey])
            {
                var sourceKey = $"{playKey}:{key}";
                Assert.True(catalog.TryGet(sourceKey, vi, out var viText));
                Assert.True(catalog.TryGet(sourceKey, en, out var enText));
                Assert.False(string.IsNullOrWhiteSpace(viText.Prompt));
                Assert.False(string.IsNullOrWhiteSpace(viText.Answer));
                Assert.False(string.IsNullOrWhiteSpace(enText.Prompt));
                Assert.False(string.IsNullOrWhiteSpace(enText.Answer));
                Assert.NotEqual(viText.Prompt, enText.Prompt);
                Assert.NotEqual(viText.Answer, enText.Answer);
            }
        }
    }

    [Fact]
    public void Bang_chu_mac_dinh_du_song_ngu_cho_6_man_choi_moi()
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();

        var catalog = provider.GetRequiredService<PlayReviewCardCatalog>();
        var vi = new CultureInfo("vi");
        var en = new CultureInfo("en");

        var newPlays = new[]
        {
            PlayPolicy.StrokeRace,
            PlayPolicy.ShadowingBeat,
            PlayPolicy.SentenceSwitchyard,
            PlayPolicy.GitConflict,
            PlayPolicy.SqlOptimizer,
            PlayPolicy.CiDomino,
        };

        foreach (var playKey in newPlays)
        {
            Assert.Contains(playKey, PlayPolicy.Keys);
            Assert.NotEmpty(PlayPolicy.QuestionKeysByPlay[playKey]);
            foreach (var key in PlayPolicy.QuestionKeysByPlay[playKey])
            {
                var sourceKey = $"{playKey}:{key}";
                Assert.True(catalog.TryGet(sourceKey, vi, out var viText), sourceKey);
                Assert.True(catalog.TryGet(sourceKey, en, out var enText), sourceKey);
                Assert.False(string.IsNullOrWhiteSpace(viText.Prompt), sourceKey);
                Assert.False(string.IsNullOrWhiteSpace(viText.Answer), sourceKey);
                Assert.False(string.IsNullOrWhiteSpace(enText.Prompt), sourceKey);
                Assert.False(string.IsNullOrWhiteSpace(enText.Answer), sourceKey);
                Assert.NotEqual(viText.Prompt, enText.Prompt);
                Assert.NotEqual(viText.Answer, enText.Answer);
            }
        }
    }

    private static void AssertStartupFails(
        IReadOnlyDictionary<string, IReadOnlyList<string>> questionKeys,
        IReadOnlyDictionary<string, PlayReviewCardEntry> entries,
        string expectedMention)
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        services.PostConfigure<PlayReviewCardOptions>(options =>
        {
            options.QuestionKeysByPlay = questionKeys;
            options.Entries = entries;
        });

        using var provider = services.BuildServiceProvider();
        var ex = Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IStartupValidator>().Validate());
        Assert.Contains(expectedMention, ex.Message, StringComparison.Ordinal);
    }
}
