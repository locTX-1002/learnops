using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Roadmaps;

namespace LearnOps.Api.Tests;

// FR-21, BR-70, BR-71: unit test thuần không cần Docker.
public sealed class TodayPolicyTests
{
    [Theory]
    [InlineData("Asia/Ho_Chi_Minh")]
    [InlineData("America/New_York")]
    [InlineData("Europe/Berlin")]
    [InlineData("UTC")]
    [InlineData("Etc/UTC")]
    public void TC243_Kiem_mui_gio_IANA_chap_nhan_ma_hop_le(string timezone)
    {
        Assert.True(TodayPolicy.TryParseIanaTimeZone(timezone, out var zone, out var normalized));
        Assert.Equal(timezone, normalized);
        Assert.NotNull(zone);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Invalid/Zone")]
    [InlineData("UTC+7")]
    [InlineData("SE Asia Standard Time")]
    [InlineData("Asia/Ho_Chi_Minh ")]
    [InlineData(" Asia/Ho_Chi_Minh")]
    [InlineData("Asia/Ho_Chi_Minh\0")]
    public void TC243_Kiem_mui_gio_IANA_tu_choi_sai_va_ten_Windows(string? timezone)
    {
        Assert.False(TodayPolicy.TryParseIanaTimeZone(timezone, out _, out _));
    }

    [Fact]
    public void TC243_Ranh_gioi_3h59_va_4h00_tai_Asia_Ho_Chi_Minh()
    {
        Assert.True(TodayPolicy.TryParseIanaTimeZone("Asia/Ho_Chi_Minh", out var zone, out var id));

        // 2026-12-29 03:59:59+07:00 == 2026-12-28 20:59:59Z -> vẫn thuộc ngày học 2026-12-28.
        var beforeCutoff = new DateTimeOffset(2026, 12, 28, 20, 59, 59, TimeSpan.Zero);
        var windowBefore = TodayPolicy.GetStudyDayWindow(beforeCutoff, zone, id);
        Assert.Equal(new DateOnly(2026, 12, 28), windowBefore.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 12, 27, 21, 0, 0, TimeSpan.Zero), windowBefore.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 12, 28, 21, 0, 0, TimeSpan.Zero), windowBefore.EndUtc);

        // 2026-12-29 04:00:00+07:00 == 2026-12-28 21:00:00Z -> sang ngày học 2026-12-29.
        var atCutoff = new DateTimeOffset(2026, 12, 28, 21, 0, 0, TimeSpan.Zero);
        var windowAt = TodayPolicy.GetStudyDayWindow(atCutoff, zone, id);
        Assert.Equal(new DateOnly(2026, 12, 29), windowAt.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 12, 28, 21, 0, 0, TimeSpan.Zero), windowAt.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 12, 29, 21, 0, 0, TimeSpan.Zero), windowAt.EndUtc);
    }

    [Fact]
    public void TC244_Doi_gio_mua_he_America_New_York_xuan_23_gio_va_thu_25_gio()
    {
        Assert.True(TodayPolicy.TryParseIanaTimeZone("America/New_York", out var zone, out var id));

        // Đổi giờ mùa xuân: 2026-03-08 02:00 EST nhảy sang 03:00 EDT.
        // 2026-03-08 03:59:59 EDT == 2026-03-08 07:59:59Z -> vẫn thuộc ngày học 2026-03-07 (23 giờ).
        var springBefore = TodayPolicy.GetStudyDayWindow(new DateTimeOffset(2026, 3, 8, 7, 59, 59, TimeSpan.Zero), zone, id);
        Assert.Equal(new DateOnly(2026, 3, 7), springBefore.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 3, 7, 9, 0, 0, TimeSpan.Zero), springBefore.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 3, 8, 8, 0, 0, TimeSpan.Zero), springBefore.EndUtc);
        Assert.Equal(TimeSpan.FromHours(23), springBefore.EndUtc - springBefore.StartUtc);

        // 2026-03-08 04:00:00 EDT == 2026-03-08 08:00:00Z -> sang ngày học 2026-03-08 (24 giờ).
        var springAt = TodayPolicy.GetStudyDayWindow(new DateTimeOffset(2026, 3, 8, 8, 0, 0, TimeSpan.Zero), zone, id);
        Assert.Equal(new DateOnly(2026, 3, 8), springAt.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 3, 8, 8, 0, 0, TimeSpan.Zero), springAt.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 3, 9, 8, 0, 0, TimeSpan.Zero), springAt.EndUtc);

        // Đổi giờ mùa thu: 2026-11-01 02:00 EDT lùi về 01:00 EST.
        // 2026-11-01 03:59:59 EST == 2026-11-01 08:59:59Z -> vẫn thuộc ngày học 2026-10-31 (25 giờ).
        var fallBefore = TodayPolicy.GetStudyDayWindow(new DateTimeOffset(2026, 11, 1, 8, 59, 59, TimeSpan.Zero), zone, id);
        Assert.Equal(new DateOnly(2026, 10, 31), fallBefore.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 10, 31, 8, 0, 0, TimeSpan.Zero), fallBefore.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero), fallBefore.EndUtc);
        Assert.Equal(TimeSpan.FromHours(25), fallBefore.EndUtc - fallBefore.StartUtc);

        // 2026-11-01 04:00:00 EST == 2026-11-01 09:00:00Z -> sang ngày học 2026-11-01.
        var fallAt = TodayPolicy.GetStudyDayWindow(new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero), zone, id);
        Assert.Equal(new DateOnly(2026, 11, 1), fallAt.StudyDate);
        Assert.Equal(new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero), fallAt.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 9, 0, 0, TimeSpan.Zero), fallAt.EndUtc);
    }

    [Fact]
    public void TC247_Kiem_muc_tieu_ngay_chan_0_va_4()
    {
        Assert.Equal((short)1, UserPreferences.DefaultDailyGoal);
        Assert.True(UserPreferences.IsValidDailyGoal(1));
        Assert.True(UserPreferences.IsValidDailyGoal(2));
        Assert.True(UserPreferences.IsValidDailyGoal(3));
        Assert.False(UserPreferences.IsValidDailyGoal(0));
        Assert.False(UserPreferences.IsValidDailyGoal(4));
        Assert.False(UserPreferences.IsValidDailyGoal(-1));
    }
}
