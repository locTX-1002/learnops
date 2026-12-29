using System.Net;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// FR-21, BR-69..BR-71, NFR-02: kiểm thử tích hợp GET /api/today trên PostgreSQL (CI chạy).
public sealed class TodayApiTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC243_Api_today_ranh_gioi_3h59_va_4h00_va_mui_gio_sai_tra_400()
    {
        // 2026-12-29 03:59:59+07:00 == 2026-12-28 20:59:59Z -> vẫn thuộc ngày học 2026-12-28.
        // Đặt đồng hồ trước khi đăng nhập, nếu không phiên vừa tạo đã hết hạn.
        var at0359 = new DateTimeOffset(2026, 12, 28, 20, 59, 59, TimeSpan.Zero);
        Host.Clock.SetUtcNow(at0359);
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Fullstack", ["Bai 1", "Bai 2"]);
        var errId = await SeedErrorLogAsync(user.Id, tree["Bai 1"], "Loi cu tu hom qua");

        await using (var db = Database.CreateContext())
        {
            await db.ErrorLogs.IgnoreQueryFilters()
                .Where(e => e.Id == errId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(e => e.CreatedAt, at0359.AddDays(-2))
                    .SetProperty(e => e.UpdatedAt, at0359.AddDays(-2)), Ct);

            await db.Items
                .Where(i => i.Id == tree["Bai 1"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, at0359.AddMinutes(-30)), Ct);

            var hw = new Homework
            {
                UserId = user.Id,
                RoadmapId = tree.RoadmapId,
                WeekId = tree.Weeks[0],
                BriefMd = "Bai tap",
                SubmissionUrl = "https://github.com/learnops/hw",
                SubmittedAt = at0359.AddMinutes(-20),
                CreatedAt = at0359.AddDays(-1),
                UpdatedAt = at0359.AddMinutes(-20),
            };
            db.Homeworks.Add(hw);

            var card = new ReviewCard
            {
                UserId = user.Id,
                SourceType = ReviewSourceType.ErrorLog,
                SourceId = errId,
                SourceKey = "",
                State = ReviewCardState.Review,
                Stability = 2.0,
                Difficulty = 5.0,
                Reps = 1,
                LastReviewAt = at0359.AddMinutes(-10),
                NextReviewAt = at0359.AddDays(-1),
                CreatedAt = at0359.AddDays(-2),
                UpdatedAt = at0359.AddMinutes(-10),
            };
            db.ReviewCards.Add(card);
            await db.SaveChangesAsync(Ct);

            db.ReviewLogs.Add(new ReviewLog
            {
                UserId = user.Id,
                ReviewCardId = card.Id,
                Rating = 3,
                StateBefore = ReviewCardState.New,
                StateAfter = ReviewCardState.Review,
                IntervalMinutes = 1440,
                ReviewedAt = at0359.AddMinutes(-10),
            });
            await db.SaveChangesAsync(Ct);
        }

        // 03:59:59+07:00 vẫn thấy đủ 3 việc đã làm trong ngày học 2026-12-28.
        var before = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal("2026-12-28", before.GetProperty("studyDate").GetString());
        Assert.Equal(3, before.GetProperty("progress").GetProperty("completedCount").GetInt32());
        Assert.Equal(1, before.GetProperty("progress").GetProperty("itemsDone").GetInt32());
        Assert.Equal(1, before.GetProperty("progress").GetProperty("homeworksSubmitted").GetInt32());
        Assert.Equal(1, before.GetProperty("progress").GetProperty("reviewsCompleted").GetInt32());
        Assert.True(before.GetProperty("progress").GetProperty("goalReached").GetBoolean());

        // 2026-12-29 04:00:00+07:00 == 2026-12-28 21:00:00Z -> sang ngày học mới, tiến độ về 0.
        Host.Clock.SetUtcNow(at0359.AddSeconds(1));
        var after = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal("2026-12-29", after.GetProperty("studyDate").GetString());
        Assert.Equal(0, after.GetProperty("progress").GetProperty("completedCount").GetInt32());
        Assert.False(after.GetProperty("progress").GetProperty("goalReached").GetBoolean());

        // Thiếu hoặc sai múi giờ IANA -> 400 validation_failed ở trường tz.
        foreach (var path in new[] { "/api/today", "/api/today?tz=UTC%2B7", "/api/today?tz=SE+Asia+Standard+Time" })
        {
            var problem = await ProblemAsync(user, HttpMethod.Get, path, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(problem.GetProperty("errors").TryGetProperty("tz", out _));
        }
    }

    [Fact]
    public async Task TC244_Api_today_doi_gio_mua_he_America_New_York()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "DST", ["Bai DST"]);

        // 2026-03-08 02:00 EST -> 03:00 EDT. Hoàn thành lúc 03:15 EDT (07:15Z) thuộc ngày học 2026-03-07.
        var completedAt = new DateTimeOffset(2026, 3, 8, 7, 15, 0, TimeSpan.Zero);
        await using (var db = Database.CreateContext())
        {
            await db.Items
                .Where(i => i.Id == tree["Bai DST"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, completedAt), Ct);
        }

        Host.Clock.SetUtcNow(new DateTimeOffset(2026, 3, 8, 7, 59, 59, TimeSpan.Zero));
        var before = await OkAsync(user, HttpMethod.Get, "/api/today?tz=America%2FNew_York");
        Assert.Equal("2026-03-07", before.GetProperty("studyDate").GetString());
        Assert.Equal(1, before.GetProperty("progress").GetProperty("itemsDone").GetInt32());

        Host.Clock.SetUtcNow(new DateTimeOffset(2026, 3, 8, 8, 0, 0, TimeSpan.Zero));
        var after = await OkAsync(user, HttpMethod.Get, "/api/today?tz=America%2FNew_York");
        Assert.Equal("2026-03-08", after.GetProperty("studyDate").GetString());
        Assert.Equal(0, after.GetProperty("progress").GetProperty("itemsDone").GetInt32());
    }

    [Fact]
    public async Task TC245_Api_today_co_lap_du_lieu_nguoi_khac()
    {
        var userA = await AddAccountAsync();
        var userB = await AddAccountAsync();
        var treeB = await SeedTreeAsync(userB.Id, "Lo trinh B", ["Bai bi mat cua B"]);
        var errB = await SeedErrorLogAsync(userB.Id, treeB["Bai bi mat cua B"], "Loi bi mat cua B");

        await using (var db = Database.CreateContext())
        {
            await db.ErrorLogs.IgnoreQueryFilters()
                .Where(e => e.Id == errB)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(e => e.RootCauseMd, "Nguyen nhan")
                    .SetProperty(e => e.FixMd, "Cach sua")
                    .SetProperty(e => e.CreatedAt, BaseTime.AddDays(-3))
                    .SetProperty(e => e.UpdatedAt, BaseTime.AddDays(-3)), Ct);

            await db.Items
                .Where(i => i.Id == treeB["Bai bi mat cua B"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddMinutes(-5)), Ct);

            db.ReviewCards.Add(new ReviewCard
            {
                UserId = userB.Id,
                SourceType = ReviewSourceType.ErrorLog,
                SourceId = errB,
                SourceKey = "",
                State = ReviewCardState.Review,
                Stability = 1,
                Difficulty = 5,
                NextReviewAt = BaseTime.AddHours(-1),
                CreatedAt = BaseTime.AddDays(-3),
                UpdatedAt = BaseTime.AddDays(-2),
            });
            await db.SaveChangesAsync(Ct);
        }

        var todayA = await OkAsync(userA, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(0, todayA.GetProperty("progress").GetProperty("completedCount").GetInt32());
        Assert.Equal(System.Text.Json.JsonValueKind.Null, todayA.GetProperty("tasks").GetProperty("review").ValueKind);
        Assert.Equal(System.Text.Json.JsonValueKind.Null, todayA.GetProperty("tasks").GetProperty("continueLearning").ValueKind);
        Assert.Equal(System.Text.Json.JsonValueKind.Null, todayA.GetProperty("tasks").GetProperty("oldError").ValueKind);
    }

    [Fact]
    public async Task TC246_Bo_tich_roi_tich_lai_muc_hoc_khong_cong_hai_lan()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Lo trinh", ["Bai 1"]);
        var itemId = tree["Bai 1"];

        // Lần 1: tích xong.
        var v1 = await OkAsync(user, HttpMethod.Patch, $"/api/items/{itemId}", new { status = "done", version = 0 });
        var afterFirst = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(1, afterFirst.GetProperty("progress").GetProperty("itemsDone").GetInt32());
        Assert.Equal(1, afterFirst.GetProperty("progress").GetProperty("completedCount").GetInt32());

        // Bỏ tích: completed_at về null, đếm giảm về 0.
        var v2 = await OkAsync(user, HttpMethod.Patch, $"/api/items/{itemId}", new { status = "todo", version = v1.GetProperty("version").GetInt32() });
        var afterUndo = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(0, afterUndo.GetProperty("progress").GetProperty("itemsDone").GetInt32());

        // Tích lại: chỉ đếm 1, tuyệt đối không cộng thành 2.
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{itemId}", new { status = "done", version = v2.GetProperty("version").GetInt32() });
        var afterRedo = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(1, afterRedo.GetProperty("progress").GetProperty("itemsDone").GetInt32());
        Assert.Equal(1, afterRedo.GetProperty("progress").GetProperty("completedCount").GetInt32());
    }

    [Fact]
    public async Task TC247_Muc_tieu_ngay_0_va_4_bi_tu_choi_va_cap_nhat_goalReached()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Lo trinh", ["Bai 1"]);
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["Bai 1"]}", new { status = "done", version = 0 });

        foreach (var bad in new[] { 0, 4 })
        {
            using var res = await SendAsync(user, HttpMethod.Patch, "/api/me/preferences", new { dailyGoal = bad });
            var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(problem.GetProperty("errors").TryGetProperty("dailyGoal", out _));
        }

        // Mặc định mục tiêu = 1 -> đã xong 1 bài là đạt.
        var g1 = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(1, g1.GetProperty("dailyGoal").GetInt32());
        Assert.True(g1.GetProperty("progress").GetProperty("goalReached").GetBoolean());

        // Đổi mục tiêu lên 2 -> chưa đạt (1/2).
        using var patch = await SendAsync(user, HttpMethod.Patch, "/api/me/preferences", new { dailyGoal = 2 });
        Assert.Equal(HttpStatusCode.NoContent, patch.StatusCode);

        var g2 = await OkAsync(user, HttpMethod.Get, "/api/today?tz=Asia%2FHo_Chi_Minh");
        Assert.Equal(2, g2.GetProperty("dailyGoal").GetInt32());
        Assert.False(g2.GetProperty("progress").GetProperty("goalReached").GetBoolean());
    }
}
