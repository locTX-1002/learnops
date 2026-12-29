using LearnOps.Api.Modules.Review;

namespace LearnOps.Api.Tests;

// FR-20, BR-65, BR-66, Vòng 35: kiểm thử đơn vị FSRS-5 thuần và chính sách ôn thẻ (không cần Docker).
public sealed class Fsrs5EngineTests
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 29, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Trong_so_mac_dinh_khop_bo_19_tham_so_fsrs5_chinh_thuc()
    {
        double[] expected =
        [
            0.40255, 1.18385, 3.173, 15.69105,
            7.1949, 0.5345, 1.4604, 0.0046,
            1.54575, 0.1192, 1.01925, 1.9395,
            0.11, 0.29605, 2.2698, 0.2315,
            2.9898, 0.51655, 0.6621,
        ];

        Assert.Equal(expected, Fsrs5Engine.DefaultWeights);
        Assert.Equal(0.9, Fsrs5Engine.DesiredRetention);
        Assert.Equal(-0.5, Fsrs5Engine.Decay);
        Assert.Equal(19.0 / 81.0, Fsrs5Engine.Factor, 12);
    }

    [Theory]
    [InlineData(1, ReviewCardState.Learning, 0.40255, 7.1949, 10, "minute")]
    [InlineData(2, ReviewCardState.Review, 1.18385, 6.4883, 1, "day")]
    [InlineData(3, ReviewCardState.Review, 3.173, 5.2824, 3, "day")]
    [InlineData(4, ReviewCardState.Review, 15.69105, 3.2245, 16, "day")]
    public void The_moi_khop_chinh_xac_vector_kiem_thu_fsrs5(
        int rating,
        ReviewCardState expectedState,
        double expectedStability,
        double expectedDifficulty,
        int expectedValue,
        string expectedUnit)
    {
        var result = Fsrs5Engine.Grade(Fsrs5CardSnapshot.NewCard, rating, BaseTime);

        Assert.Equal(ReviewCardState.New, result.StateBefore);
        Assert.Equal(expectedState, result.StateAfter);
        Assert.Equal(expectedStability, result.Stability, 5);
        Assert.Equal(expectedDifficulty, result.Difficulty, 4);
        Assert.Equal(expectedValue, result.Interval.Value);
        Assert.Equal(expectedUnit, result.Interval.Unit);
        Assert.Equal(1, result.Reps);
        Assert.Equal(0, result.Lapses);
        Assert.Equal(BaseTime.AddMinutes(result.Interval.TotalMinutes), result.NextReviewAt);
    }

    [Fact]
    public void Bat_bien_don_dieu_luon_giu_o_moi_trang_thai_va_on_cung_ngay()
    {
        var cases = new[]
        {
            Fsrs5CardSnapshot.NewCard,
            new Fsrs5CardSnapshot(ReviewCardState.Learning, 0.40255, 7.1949, 1, 0, BaseTime.AddMinutes(-30)),
            new Fsrs5CardSnapshot(ReviewCardState.Learning, 0.05, 9.8, 3, 0, BaseTime.AddMinutes(-10)),
            new Fsrs5CardSnapshot(ReviewCardState.Review, 3.173, 5.2824, 2, 0, BaseTime.AddDays(-3)),
            new Fsrs5CardSnapshot(ReviewCardState.Review, 1.0, 9.5, 4, 1, BaseTime.AddDays(-1)),
            new Fsrs5CardSnapshot(ReviewCardState.Review, 15.0, 4.0, 5, 0, BaseTime.AddHours(-2)),
            new Fsrs5CardSnapshot(ReviewCardState.Relearning, 0.3, 8.5, 6, 2, BaseTime.AddMinutes(-15)),
            new Fsrs5CardSnapshot(ReviewCardState.Relearning, 0.8, 7.0, 5, 1, BaseTime.AddDays(-2)),
        };

        foreach (var card in cases)
        {
            var preview = Fsrs5Engine.PreviewIntervals(card, BaseTime);
            Assert.True(preview.Again.TotalMinutes < preview.Hard.TotalMinutes);
            Assert.True(preview.Hard.TotalMinutes < preview.Good.TotalMinutes);
            Assert.True(preview.Good.TotalMinutes < preview.Easy.TotalMinutes);

            // PreviewIntervals và Grade phải khớp 100%.
            Assert.Equal(Fsrs5Engine.Grade(card, 1, BaseTime).Interval, preview.Again);
            Assert.Equal(Fsrs5Engine.Grade(card, 2, BaseTime).Interval, preview.Hard);
            Assert.Equal(Fsrs5Engine.Grade(card, 3, BaseTime).Interval, preview.Good);
            Assert.Equal(Fsrs5Engine.Grade(card, 4, BaseTime).Interval, preview.Easy);
        }
    }

    [Fact]
    public void Muc_quen_luon_hen_lai_10_phut_cho_moi_the_nhung_van_cap_nhat_fsrs5()
    {
        var cases = new[]
        {
            Fsrs5CardSnapshot.NewCard,
            new Fsrs5CardSnapshot(ReviewCardState.Learning, 0.40255, 7.1949, 1, 0, BaseTime.AddMinutes(-30)),
            new Fsrs5CardSnapshot(ReviewCardState.Review, 60.0, 5.0, 10, 0, BaseTime.AddDays(-60)),
            new Fsrs5CardSnapshot(ReviewCardState.Review, 15.0, 4.0, 5, 0, BaseTime.AddHours(-2)),
            new Fsrs5CardSnapshot(ReviewCardState.Relearning, 0.8, 7.0, 5, 1, BaseTime.AddDays(-2)),
        };

        foreach (var card in cases)
        {
            var graded = Fsrs5Engine.Grade(card, 1, BaseTime);
            var preview = Fsrs5Engine.PreviewIntervals(card, BaseTime);

            Assert.Equal(new Fsrs5Interval(10, Fsrs5Interval.MinuteUnit), graded.Interval);
            Assert.Equal(BaseTime.AddMinutes(10), graded.NextReviewAt);
            Assert.Equal(graded.Interval, preview.Again);
            Assert.True(graded.Stability > 0.0);
            Assert.InRange(graded.Difficulty, 1.0, 10.0);
            if (card.State != ReviewCardState.New)
            {
                Assert.NotEqual(card.Difficulty, graded.Difficulty);
            }

            Assert.True(preview.Again.TotalMinutes < preview.Hard.TotalMinutes);
            Assert.True(preview.Hard.TotalMinutes < preview.Good.TotalMinutes);
            Assert.True(preview.Good.TotalMinutes < preview.Easy.TotalMinutes);
        }
    }

    [Fact]
    public void The_review_bam_quen_tang_lapses_va_chuyen_sang_relearning()
    {
        var card = new Fsrs5CardSnapshot(ReviewCardState.Review, 10.0, 5.0, 3, 0, BaseTime.AddDays(-10));
        var result = Fsrs5Engine.Grade(card, 1, BaseTime);

        Assert.Equal(ReviewCardState.Review, result.StateBefore);
        Assert.Equal(ReviewCardState.Relearning, result.StateAfter);
        Assert.Equal(4, result.Reps);
        Assert.Equal(1, result.Lapses);
        Assert.True(result.Stability <= card.Stability);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData(-1)]
    public void Rating_ngoai_khoang_nem_ngoai_le(int rating)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => Fsrs5Engine.Grade(Fsrs5CardSnapshot.NewCard, rating, BaseTime));
    }

    [Fact]
    public void Ngay_viet_nam_utc_cong_7_cat_dung_nua_dem()
    {
        // 16:59:59Z = 23:59:59+07:00 (vẫn ngày 29/12)
        var beforeMidnightVn = new DateTimeOffset(2026, 12, 29, 16, 59, 59, TimeSpan.Zero);
        Assert.Equal(
            new DateTimeOffset(2026, 12, 28, 17, 0, 0, TimeSpan.Zero),
            ReviewPolicy.GetVietnamDayStartUtc(beforeMidnightVn));

        // 17:00:00Z = 00:00:00+07:00 (đã sang ngày 30/12)
        var atMidnightVn = new DateTimeOffset(2026, 12, 29, 17, 0, 0, TimeSpan.Zero);
        Assert.Equal(
            new DateTimeOffset(2026, 12, 29, 17, 0, 0, TimeSpan.Zero),
            ReviewPolicy.GetVietnamDayStartUtc(atMidnightVn));
    }

    [Theory]
    [InlineData(ReviewSourceType.ErrorLog, "", true)]
    [InlineData(ReviewSourceType.ErrorLog, "extra", false)]
    [InlineData(ReviewSourceType.AiQuestion, "", true)]
    [InlineData(ReviewSourceType.AiQuestion, "x", false)]
    [InlineData(ReviewSourceType.PlayMistake, "tone-track:ma1", true)]
    [InlineData(ReviewSourceType.PlayMistake, "", false)]
    [InlineData(ReviewSourceType.PlayMistake, "tone-track", false)]
    [InlineData(ReviewSourceType.PlayMistake, "tone:ma:1", false)]
    [InlineData(ReviewSourceType.PlayMistake, "tone track:ma1", false)]
    [InlineData(ReviewSourceType.LessonCheck, "chk-1", true)]
    [InlineData(ReviewSourceType.LessonCheck, "", false)]
    [InlineData(ReviewSourceType.LessonCheck, "chk 1", false)]
    public void Kiem_tra_source_key_dung_theo_loai_nguon(ReviewSourceType type, string key, bool expected)
    {
        Assert.Equal(expected, ReviewPolicy.IsSourceKeyValid(type, key));
    }

    [Fact]
    public void Source_key_qua_80_ky_tu_hoac_null_bi_tu_choi()
    {
        Assert.False(ReviewPolicy.IsSourceKeyValid(ReviewSourceType.LessonCheck, new string('a', 81)));
        Assert.False(ReviewPolicy.IsSourceKeyValid(ReviewSourceType.ErrorLog, null));
        Assert.Equal(5, ReviewPolicy.DefaultLimit);
        Assert.Equal(50, ReviewPolicy.MaxLimit);
        Assert.Equal(10, ReviewPolicy.DailyNewLimit);
    }
}
