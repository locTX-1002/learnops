using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Common.Time;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// API #76: unit test thuần cho BuildResponse + kiểm thử tích hợp GET /api/dashboard/activity trên PostgreSQL (CI chạy).
public sealed class DashboardActivityUnitTests
{
    [Fact]
    public void BuildResponse_tao_du_ngay_tang_dan_va_tinh_streak_chinh_xac()
    {
        Assert.True(StudyDay.TryParseIanaTimeZone("Asia/Ho_Chi_Minh", out var zone, out var id));
        var startDate = new DateOnly(2026, 12, 25);
        var endDate = new DateOnly(2026, 12, 31); // 7 ngày

        DateTimeOffset Vn(int day, int hour, int minute = 0) =>
            new DateTimeOffset(2026, 12, day, hour, minute, 0, TimeSpan.FromHours(7)).ToUniversalTime();

        var lessons = new[]
        {
            Vn(25, 10),
            Vn(26, 10),
            Vn(27, 10),
            // 28/12 03:30+07 thuộc ngày học 27/12 (ranh giới 4h sáng).
            Vn(28, 3, 30),
            Vn(30, 9),
            Vn(31, 8),
        };
        var reviews = new[]
        {
            Vn(25, 12),
            Vn(29, 8),
            Vn(31, 9),
        };
        var plays = new[]
        {
            Vn(27, 20),
            Vn(31, 21),
        };

        var result = DashboardActivityService.BuildResponse(startDate, endDate, id, zone, lessons, reviews, plays);

        Assert.Equal("Asia/Ho_Chi_Minh", result.TimeZone);
        Assert.Equal("2026-12-25", result.StartDate);
        Assert.Equal("2026-12-31", result.EndDate);
        Assert.Equal(7, result.Days.Count);
        Assert.Equal(11, result.TotalActions);
        Assert.Equal(6, result.ActiveDays); // 28/12 rỗng vì 03:30 tính về 27/12
        Assert.Equal(3, result.CurrentStreak); // 29, 30, 31
        Assert.Equal(3, result.LongestStreak);

        Assert.Equal(new DashboardActivityDayResponse("2026-12-25", 2, 1, 1, 0), result.Days[0]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-26", 1, 1, 0, 0), result.Days[1]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-27", 3, 2, 0, 1), result.Days[2]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-28", 0, 0, 0, 0), result.Days[3]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-29", 1, 0, 1, 0), result.Days[4]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-30", 1, 1, 0, 0), result.Days[5]);
        Assert.Equal(new DashboardActivityDayResponse("2026-12-31", 3, 1, 1, 1), result.Days[6]);
    }

    [Fact]
    public void BuildResponse_giu_streak_khi_hom_nay_bang_0_nhung_hom_qua_co_hoc()
    {
        Assert.True(StudyDay.TryParseIanaTimeZone("UTC", out var zone, out var id));
        var startDate = new DateOnly(2026, 12, 25);
        var endDate = new DateOnly(2026, 12, 31);

        var lessons = new[]
        {
            new DateTimeOffset(2026, 12, 25, 10, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 12, 26, 10, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 12, 27, 10, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 12, 29, 10, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 12, 30, 10, 0, 0, TimeSpan.Zero),
        };

        var result = DashboardActivityService.BuildResponse(startDate, endDate, id, zone, lessons, [], []);

        Assert.Equal(2, result.CurrentStreak);
        Assert.Equal(3, result.LongestStreak);
        Assert.Equal(5, result.ActiveDays);
        Assert.Equal(5, result.TotalActions);
    }

    [Fact]
    public void BuildResponse_tra_0_khi_khong_co_hoat_dong()
    {
        Assert.True(StudyDay.TryParseIanaTimeZone("UTC", out var zone, out var id));
        var endDate = new DateOnly(2026, 12, 31);
        var startDate = endDate.AddDays(-89);

        var result = DashboardActivityService.BuildResponse(startDate, endDate, id, zone, [], [], []);

        Assert.Equal("2026-10-03", result.StartDate);
        Assert.Equal("2026-12-31", result.EndDate);
        Assert.Equal(90, result.Days.Count);
        Assert.Equal(0, result.TotalActions);
        Assert.Equal(0, result.ActiveDays);
        Assert.Equal(0, result.CurrentStreak);
        Assert.Equal(0, result.LongestStreak);
        Assert.All(result.Days, d => Assert.Equal(0, d.Count));
    }
}

public sealed class DashboardActivityApiTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task Thieu_Bearer_hoac_tham_so_sai_tra_401_va_400()
    {
        var now = new DateTimeOffset(2026, 12, 31, 5, 0, 0, TimeSpan.Zero);
        Host.Clock.SetUtcNow(now);

        using (var noAuthClient = Host.Api.CreateBffClient(clientIp: "10.14.0.1"))
        {
            using var noAuth = await noAuthClient.GetAsync("/api/dashboard/activity", Ct);
            await ProblemAssert.IsAsync(noAuth, HttpStatusCode.Unauthorized, "unauthenticated");

            noAuthClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "khong-hop-le");
            using var badAuth = await noAuthClient.GetAsync("/api/dashboard/activity", Ct);
            await ProblemAssert.IsAsync(badAuth, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var noKeyClient = Host.Api.CreateClient())
        {
            using var noKey = await noKeyClient.GetAsync("/api/dashboard/activity", Ct);
            await ProblemAssert.IsAsync(noKey, HttpStatusCode.Unauthorized, "internal_key_invalid");
        }

        var user = await AddAccountAsync();
        var badTz = await ProblemAsync(user, HttpMethod.Get, "/api/dashboard/activity?tz=Invalid%2FZone", HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(badTz.GetProperty("errors").TryGetProperty("tz", out _));

        var badDays = await ProblemAsync(user, HttpMethod.Get, "/api/dashboard/activity?days=abc", HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(badDays.GetProperty("errors").TryGetProperty("days", out _));
    }

    [Fact]
    public async Task Clamp_days_va_cach_ly_du_lieu_giua_hai_nguoi_dung()
    {
        // 2026-12-31 12:00:00+07:00 == 2026-12-31 05:00:00Z
        var now = new DateTimeOffset(2026, 12, 31, 5, 0, 0, TimeSpan.Zero);
        Host.Clock.SetUtcNow(now);

        var userA = await AddAccountAsync();
        var userB = await AddAccountAsync();

        var treeA = await SeedTreeAsync(userA.Id, "Roadmap A", ["Lesson 1", "Lesson 2", "Trashed Lesson"]);
        var treeB = await SeedTreeAsync(userB.Id, "Roadmap B", ["Lesson B"]);

        var errA = await SeedErrorLogAsync(userA.Id, treeA["Lesson 1"], "Err A");
        var errB = await SeedErrorLogAsync(userB.Id, treeB["Lesson B"], "Err B");

        await using (var db = Database.CreateContext())
        {
            // User A: 2 lessons (today, yesterday), 1 trashed lesson (excluded), 1 review (2 days ago), 1 play (today).
            await db.Items
                .Where(i => i.Id == treeA["Lesson 1"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, now.AddHours(-1)), Ct);

            await db.Items
                .Where(i => i.Id == treeA["Lesson 2"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, now.AddDays(-1)), Ct);

            await db.Items
                .Where(i => i.Id == treeA["Trashed Lesson"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, now.AddHours(-2))
                    .SetProperty(i => i.DeletedAt, now), Ct);

            db.ItemPlays.Add(new ItemPlay
            {
                Id = Guid.CreateVersion7(),
                ItemId = treeA["Lesson 1"],
                UserId = userA.Id,
                PlayKey = "demo-play",
                Results = "[]",
                FinishedAt = now.AddMinutes(-30),
            });

            var cardA = new ReviewCard
            {
                UserId = userA.Id,
                SourceType = ReviewSourceType.ErrorLog,
                SourceId = errA,
                SourceKey = "",
                State = ReviewCardState.Review,
                Stability = 2.0,
                Difficulty = 5.0,
                Reps = 1,
                LastReviewAt = now.AddDays(-2),
                NextReviewAt = now.AddDays(1),
                CreatedAt = now.AddDays(-3),
                UpdatedAt = now.AddDays(-2),
            };
            db.ReviewCards.Add(cardA);

            // User B data must never leak to User A.
            await db.Items
                .Where(i => i.Id == treeB["Lesson B"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, now.AddHours(-1)), Ct);

            db.ItemPlays.Add(new ItemPlay
            {
                Id = Guid.CreateVersion7(),
                ItemId = treeB["Lesson B"],
                UserId = userB.Id,
                PlayKey = "demo-play",
                Results = "[]",
                FinishedAt = now.AddMinutes(-15),
            });

            var cardB = new ReviewCard
            {
                UserId = userB.Id,
                SourceType = ReviewSourceType.ErrorLog,
                SourceId = errB,
                SourceKey = "",
                State = ReviewCardState.Review,
                Stability = 2.0,
                Difficulty = 5.0,
                Reps = 1,
                LastReviewAt = now.AddHours(-1),
                NextReviewAt = now.AddDays(1),
                CreatedAt = now.AddDays(-2),
                UpdatedAt = now.AddHours(-1),
            };
            db.ReviewCards.Add(cardB);
            await db.SaveChangesAsync(Ct);

            db.ReviewLogs.AddRange(
                new ReviewLog
                {
                    UserId = userA.Id,
                    ReviewCardId = cardA.Id,
                    Rating = 3,
                    StateBefore = ReviewCardState.New,
                    StateAfter = ReviewCardState.Review,
                    IntervalMinutes = 1440,
                    ReviewedAt = now.AddDays(-2),
                },
                new ReviewLog
                {
                    UserId = userB.Id,
                    ReviewCardId = cardB.Id,
                    Rating = 4,
                    StateBefore = ReviewCardState.New,
                    StateAfter = ReviewCardState.Review,
                    IntervalMinutes = 1440,
                    ReviewedAt = now.AddHours(-1),
                });
            await db.SaveChangesAsync(Ct);
        }

        // Mặc định 90 ngày, tz Asia/Ho_Chi_Minh.
        var defaultRes = await OkAsync(userA, HttpMethod.Get, "/api/dashboard/activity");
        Assert.Equal("Asia/Ho_Chi_Minh", defaultRes.GetProperty("timeZone").GetString());
        Assert.Equal("2026-10-03", defaultRes.GetProperty("startDate").GetString());
        Assert.Equal("2026-12-31", defaultRes.GetProperty("endDate").GetString());
        Assert.Equal(90, defaultRes.GetProperty("days").GetArrayLength());
        Assert.Equal(4, defaultRes.GetProperty("totalActions").GetInt32());
        Assert.Equal(3, defaultRes.GetProperty("activeDays").GetInt32());
        Assert.Equal(3, defaultRes.GetProperty("currentStreak").GetInt32());
        Assert.Equal(3, defaultRes.GetProperty("longestStreak").GetInt32());

        var daysArray = defaultRes.GetProperty("days");
        var today = daysArray[89];
        Assert.Equal("2026-12-31", today.GetProperty("date").GetString());
        Assert.Equal(2, today.GetProperty("count").GetInt32());
        Assert.Equal(1, today.GetProperty("lessons").GetInt32());
        Assert.Equal(0, today.GetProperty("reviews").GetInt32());
        Assert.Equal(1, today.GetProperty("plays").GetInt32());

        var yesterday = daysArray[88];
        Assert.Equal("2026-12-30", yesterday.GetProperty("date").GetString());
        Assert.Equal(1, yesterday.GetProperty("lessons").GetInt32());

        var twoDaysAgo = daysArray[87];
        Assert.Equal("2026-12-29", twoDaysAgo.GetProperty("date").GetString());
        Assert.Equal(1, twoDaysAgo.GetProperty("reviews").GetInt32());

        // Clamp dưới 7 và trên 180.
        var clampedMin = await OkAsync(userA, HttpMethod.Get, "/api/dashboard/activity?days=3&tz=UTC");
        Assert.Equal("UTC", clampedMin.GetProperty("timeZone").GetString());
        Assert.Equal(7, clampedMin.GetProperty("days").GetArrayLength());

        var clampedMax = await OkAsync(userA, HttpMethod.Get, "/api/dashboard/activity?days=365&tz=UTC");
        Assert.Equal(180, clampedMax.GetProperty("days").GetArrayLength());

        // User B chỉ thấy dữ liệu của chính B (1 lesson, 1 review, 1 play).
        var userBRes = await OkAsync(userB, HttpMethod.Get, "/api/dashboard/activity?days=7&tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(3, userBRes.GetProperty("totalActions").GetInt32());
        Assert.Equal(1, userBRes.GetProperty("activeDays").GetInt32());
        Assert.Equal(1, userBRes.GetProperty("currentStreak").GetInt32());
    }
}
