using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// FR-20, BR-64..BR-68, API #69 & #70: kiểm thử tích hợp với PostgreSQL (Testcontainers, chạy trên CI).
public sealed class ReviewApiTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task Hang_doi_loc_loi_thieu_mat_sau_dem_incomplete_va_xep_the_den_han_truoc()
    {
        var user = await AddAccountAsync();
        var completeId = await SeedErrorLogAsync(user.Id, "FK lỗi khi migrate", "Thiếu index", "Thêm HasIndex", BaseTime.AddDays(-2));
        await SeedErrorLogAsync(user.Id, "Lỗi đang viết dở", null, "   ", BaseTime.AddDays(-1));
        var secondCompleteId = await SeedErrorLogAsync(user.Id, "CORS blocked", "Thiếu header", null, BaseTime.AddHours(-3));

        // Chấm completeId ở quá khứ để nó trở thành thẻ đến hạn.
        var graded = await OkAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = completeId,
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        });
        Assert.Equal(1, graded.GetProperty("card").GetProperty("version").GetInt32());
        Assert.Equal(1, graded.GetProperty("reviewedTodayCount").GetInt32());
        Assert.Equal(9, graded.GetProperty("newRemainingToday").GetInt32());
        Assert.Equal(1, graded.GetProperty("incompleteErrorLogCount").GetInt32());

        await using (var db = Database.CreateContext())
        {
            await db.ReviewCards
                .Where(c => c.UserId == user.Id && c.SourceId == completeId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.NextReviewAt, BaseTime.AddMinutes(-5)), Ct);
        }

        var due = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5");
        Assert.Equal(1, due.GetProperty("dueCount").GetInt32());
        Assert.Equal(1, due.GetProperty("newCount").GetInt32());
        Assert.Equal(1, due.GetProperty("incompleteErrorLogCount").GetInt32());
        var cards = due.GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal(2, cards.Count);
        Assert.Equal(completeId, cards[0].GetProperty("sourceId").GetGuid());
        Assert.Equal(secondCompleteId, cards[1].GetProperty("sourceId").GetGuid());
    }

    // Đổi mốc ngày của Ôn tập khỏi 4:00 sáng giờ người học (BR-65, BR-71) thì đỏ.
    [Fact]
    public async Task TC249_So_the_moi_con_lai_dat_lai_luc_4h_sang_theo_gio_nguoi_hoc()
    {
        // 03:55 ngày 29/12/2026 ở Việt Nam, 15:55 ngày 28/12 ở New York.
        var before = new DateTimeOffset(2026, 12, 28, 20, 55, 0, TimeSpan.Zero);
        Host.Clock.SetUtcNow(before);
        var user = await AddAccountAsync();
        var errorId = await SeedErrorLogAsync(user.Id, "FK lỗi", "Thiếu index", "Thêm index", before.AddDays(-1));

        var graded = await OkAsync(user, HttpMethod.Post, "/api/review/grade?tz=Asia%2FHo_Chi_Minh", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        });
        Assert.Equal(9, graded.GetProperty("newRemainingToday").GetInt32());

        Host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 28, 20, 59, 59, TimeSpan.Zero));
        await AssertTodayAsync("?tz=Asia%2FHo_Chi_Minh", reviewed: 1, newRemaining: 9);

        // 04:00 ở Việt Nam: sang ngày mới. Không gửi tz thì cũng theo giờ Việt Nam. New York vẫn là chiều 28/12.
        Host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 28, 21, 0, 0, TimeSpan.Zero));
        await AssertTodayAsync("?tz=Asia%2FHo_Chi_Minh", reviewed: 0, newRemaining: 10);
        await AssertTodayAsync("", reviewed: 0, newRemaining: 10);
        await AssertTodayAsync("?tz=America%2FNew_York", reviewed: 1, newRemaining: 9);

        async Task AssertTodayAsync(string query, int reviewed, int newRemaining)
        {
            var due = await OkAsync(user, HttpMethod.Get, $"/api/review/due{query}");
            Assert.Equal(reviewed, due.GetProperty("reviewedTodayCount").GetInt32());
            Assert.Equal(newRemaining, due.GetProperty("newRemainingToday").GetInt32());
        }
    }

    [Fact]
    public async Task Han_muc_10_the_moi_moi_ngay_khong_chan_the_den_han()
    {
        var user = await AddAccountAsync();
        var ids = new List<Guid>();
        for (var i = 0; i < 12; i++)
        {
            ids.Add(await SeedErrorLogAsync(user.Id, $"Lỗi {i}", "Nguyên nhân", "Cách sửa", BaseTime.AddMinutes(-100 + i)));
        }

        for (var i = 0; i < 10; i++)
        {
            await OkAsync(user, HttpMethod.Post, "/api/review/grade", new
            {
                sourceType = "error_log",
                sourceId = ids[i],
                sourceKey = "",
                rating = 3,
                version = (int?)null,
            });
        }

        var queue = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5");
        Assert.Equal(0, queue.GetProperty("newRemainingToday").GetInt32());
        Assert.Equal(2, queue.GetProperty("newCount").GetInt32());
        Assert.Equal(0, queue.GetProperty("cards").GetArrayLength());

        // Tab cũ còn mở thẻ mới thứ 11: không chấm được và không tạo lịch.
        using (var overLimit = await SendAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = ids[10],
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        }))
        {
            Assert.Equal(HttpStatusCode.Conflict, overLimit.StatusCode);
        }

        await using (var db = Database.CreateContext())
        {
            Assert.Equal(10, await db.ReviewCards.CountAsync(c => c.UserId == user.Id, Ct));
        }

        // Đưa 1 thẻ đã có lịch về quá hạn: vẫn phải hiện dù đã hết hạn mức thẻ mới.
        await using (var db = Database.CreateContext())
        {
            await db.ReviewCards
                .Where(c => c.UserId == user.Id && c.SourceId == ids[0])
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.NextReviewAt, BaseTime.AddMinutes(-1)), Ct);
        }

        var dueOnly = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5");
        Assert.Equal(1, dueOnly.GetProperty("dueCount").GetInt32());
        Assert.Equal(1, dueOnly.GetProperty("cards").GetArrayLength());
        Assert.Equal(ids[0], dueOnly.GetProperty("cards")[0].GetProperty("sourceId").GetGuid());
    }

    [Fact]
    public async Task Cham_the_xung_dot_version_tra_409_idor_tra_404_va_activity_log_khong_chua_noi_dung()
    {
        var owner = await AddAccountAsync();
        var stranger = await AddAccountAsync();
        const string secretSymptom = "Bí mật lỗi không được vào log";
        var errorId = await SeedErrorLogAsync(owner.Id, secretSymptom, "Nguyên nhân bí mật", "Sửa bí mật", BaseTime);

        // Chống IDOR: người khác chấm thẻ của owner phải 404.
        using (var idor = await SendAsync(stranger, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        }))
        {
            await ProblemAssert.IsAsync(idor, HttpStatusCode.NotFound, "not_found");
        }

        // Lần chấm đầu hợp lệ.
        await OkAsync(owner, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 1,
            version = (int?)null,
        });

        // Gửi lại version = null hoặc version cũ phải 409.
        using (var conflictNull = await SendAsync(owner, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        }))
        {
            await ProblemAssert.IsAsync(conflictNull, HttpStatusCode.Conflict, "version_conflict");
        }

        using (var conflictStale = await SendAsync(owner, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 3,
            version = 0,
        }))
        {
            await ProblemAssert.IsAsync(conflictStale, HttpStatusCode.Conflict, "version_conflict");
        }

        // activity_logs có action review_completed và tuyệt đối không chứa nội dung thẻ.
        await using var db = Database.CreateContext();
        var log = await db.ActivityLogs.AsNoTracking()
            .SingleAsync(a => a.UserId == owner.Id && a.Action == ActivityAction.ReviewCompleted, Ct);
        Assert.Equal(ActivityEntityType.ReviewCard, log.EntityType);
        Assert.NotNull(log.After);
        Assert.DoesNotContain(secretSymptom, log.After, StringComparison.Ordinal);
        Assert.DoesNotContain("bí mật", log.After, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Xoa_mem_an_the_giu_lich_khoi_phuc_con_lich_xoa_han_xoa_sach()
    {
        var user = await AddAccountAsync();
        var errorId = await SeedErrorLogAsync(user.Id, "NullRef", "Chưa kiểm null", "Thêm guard", BaseTime);

        var graded = await OkAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = errorId,
            sourceKey = "",
            rating = 3,
            version = (int?)null,
        });
        var savedNextReview = graded.GetProperty("card").GetProperty("nextReviewAt").GetDateTimeOffset();

        await DeleteAsync(user, $"/api/error-logs/{errorId}");
        var hidden = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5");
        Assert.Equal(0, hidden.GetProperty("dueCount").GetInt32());
        Assert.Equal(0, hidden.GetProperty("newCount").GetInt32());

        await using (var db = Database.CreateContext())
        {
            var card = await db.ReviewCards.AsNoTracking()
                .SingleAsync(c => c.UserId == user.Id && c.SourceId == errorId, Ct);
            Assert.Equal(savedNextReview, card.NextReviewAt);
        }

        await RestoreOkAsync(user, "error-log", errorId);
        await using (var db = Database.CreateContext())
        {
            await db.ReviewCards
                .Where(c => c.UserId == user.Id && c.SourceId == errorId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.NextReviewAt, BaseTime.AddMinutes(-1)), Ct);
        }

        var restored = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5");
        Assert.Equal(1, restored.GetProperty("dueCount").GetInt32());
        Assert.Equal(errorId, restored.GetProperty("cards")[0].GetProperty("sourceId").GetGuid());

        await DeleteAsync(user, $"/api/error-logs/{errorId}");
        await OkAsync(user, HttpMethod.Delete, $"/api/trash/error-log/{errorId}");

        await using (var db = Database.CreateContext())
        {
            Assert.False(await db.ReviewCards.AnyAsync(c => c.UserId == user.Id && c.SourceId == errorId, Ct));
        }
    }

    [Fact]
    public async Task Cau_sai_man_choi_gom_nhom_dung_theo_cap_item_va_play_key()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Tiếng Trung", ["Bốn thanh"]);
        var itemId = tree["Bốn thanh"];

        await using (var db = Database.CreateContext())
        {
            await db.Items.Where(i => i.Id == itemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.PlayKey, PlayPolicy.ToneTrack)
                    .SetProperty(i => i.DescriptionMd, "Mô tả bài không được dùng làm đáp án."), Ct);
        }

        var playBody = new
        {
            results = new[]
            {
                new { key = "ma1", misses = 0 },
                new { key = "ma2", misses = 2 },
                new { key = "la-khong-co", misses = 3 },
            },
            track = new[] { 0, 50, 100 },
        };
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", playBody);
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", playBody);

        var expected = PlayReviewCardCatalog.DefaultEntries["tone-track:ma2"];

        var dueVi = await OkWithLanguageAsync(user, HttpMethod.Get, "/api/review/due?limit=5&sourceType=play_mistake", "vi");
        var viCards = dueVi.GetProperty("cards").EnumerateArray().ToList();
        Assert.Single(viCards);
        Assert.Equal("play_mistake", viCards[0].GetProperty("sourceType").GetString());
        Assert.Equal(itemId, viCards[0].GetProperty("sourceId").GetGuid());
        Assert.Equal("tone-track:ma2", viCards[0].GetProperty("sourceKey").GetString());
        Assert.Equal(expected.Vi.Prompt, viCards[0].GetProperty("prompt").GetString());
        Assert.Equal(expected.Vi.Answer, viCards[0].GetProperty("answer").GetString());
        Assert.DoesNotContain("Mô tả bài không được dùng làm đáp án", viCards[0].GetProperty("answer").GetString(), StringComparison.Ordinal);

        var dueEn = await OkWithLanguageAsync(user, HttpMethod.Get, "/api/review/due?limit=5&sourceType=play_mistake", "en");
        var enCards = dueEn.GetProperty("cards").EnumerateArray().ToList();
        Assert.Single(enCards);
        Assert.Equal(expected.En.Prompt, enCards[0].GetProperty("prompt").GetString());
        Assert.Equal(expected.En.Answer, enCards[0].GetProperty("answer").GetString());

        using (var unknownGrade = await SendAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "play_mistake",
            sourceId = itemId,
            sourceKey = "tone-track:la-khong-co",
            rating = 3,
            version = (int?)null,
        }))
        {
            await ProblemAssert.IsAsync(unknownGrade, HttpStatusCode.NotFound, "not_found");
        }

        var graded = await OkAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "play_mistake",
            sourceId = itemId,
            sourceKey = "tone-track:ma2",
            rating = 1,
            version = (int?)null,
        });
        var interval = graded.GetProperty("card").GetProperty("interval");
        Assert.Equal(10, interval.GetProperty("value").GetInt32());
        Assert.Equal("minute", interval.GetProperty("unit").GetString());
    }

    [Fact]
    public async Task Lesson_check_chi_lay_bai_done_con_song_cua_lo_trinh_mau_va_giu_lich_khi_sua_noi_dung()
    {
        const string templateLessonMd = """
            Bài học mẫu.

            # Thử nhanh

            1. Câu hỏi một?
            2. Câu hỏi thiếu đáp án?
            3. Câu hỏi ba?

            **Đáp án:**

            1. Đáp án một.
            3. Đáp án ba.

            **Video:** [Video mẫu](https://www.youtube.com/watch?v=YLyjnhiDFno)

            **Đọc thêm:**

            - [Tài liệu](https://example.com/doc)
            """;

        const string updatedLessonMd = """
            Bài học mẫu đã sửa.

            # Thử nhanh

            1. Câu hỏi một mới?
            3. Câu hỏi ba mới?

            **Đáp án:**

            1. Đáp án một mới.
            3. Đáp án ba mới.
            """;

        var user = await AddAccountAsync();
        var templateTree = await SeedTreeAsync(user.Id, "Fullstack .NET", ["Bài đã xong", "Bài chưa xong", "Bài đã xóa"]);
        var customTree = await SeedTreeAsync(user.Id, "Lộ trình tự tạo", ["Bài tự tạo đã xong"]);

        var doneItemId = templateTree["Bài đã xong"];
        var todoItemId = templateTree["Bài chưa xong"];
        var deletedDoneItemId = templateTree["Bài đã xóa"];
        var customDoneItemId = customTree["Bài tự tạo đã xong"];

        await using (var db = Database.CreateContext())
        {
            await db.Roadmaps.Where(r => r.Id == templateTree.RoadmapId)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.TemplateId, "fullstack-dotnet"), Ct);

            await db.Items.Where(i => i.Id == doneItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddHours(-2))
                    .SetProperty(i => i.DescriptionMd, templateLessonMd), Ct);

            await db.Items.Where(i => i.Id == todoItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Todo)
                    .SetProperty(i => i.DescriptionMd, templateLessonMd), Ct);

            await db.Items.Where(i => i.Id == deletedDoneItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddHours(-1))
                    .SetProperty(i => i.DescriptionMd, templateLessonMd)
                    .SetProperty(i => i.DeletedAt, BaseTime.AddMinutes(-10)), Ct);

            await db.Items.Where(i => i.Id == customDoneItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddHours(-1))
                    .SetProperty(i => i.DescriptionMd, templateLessonMd), Ct);
        }

        var due = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=10&sourceType=lesson_check");
        var cards = due.GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal(2, cards.Count);
        Assert.All(cards, c =>
        {
            Assert.Equal("lesson_check", c.GetProperty("sourceType").GetString());
            Assert.Equal(doneItemId, c.GetProperty("sourceId").GetGuid());
        });
        Assert.Equal(["1", "3"], cards.Select(c => c.GetProperty("sourceKey").GetString()).ToArray());
        Assert.Equal("Câu hỏi một?", cards[0].GetProperty("prompt").GetString());
        Assert.Equal("Đáp án một.", cards[0].GetProperty("answer").GetString());
        Assert.Equal("Đáp án ba.", cards[1].GetProperty("answer").GetString());
        Assert.DoesNotContain("Video:", cards[1].GetProperty("answer").GetString(), StringComparison.Ordinal);

        // Chấm câu 1 hợp lệ; câu thiếu đáp án, bài chưa xong, bài đã xóa và bài tự tạo đều 404.
        await OkAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "lesson_check",
            sourceId = doneItemId,
            sourceKey = "1",
            rating = 3,
            version = (int?)null,
        });

        foreach (var (sourceId, sourceKey) in new[]
        {
            (doneItemId, "2"),
            (todoItemId, "1"),
            (deletedDoneItemId, "1"),
            (customDoneItemId, "1"),
        })
        {
            using var res = await SendAsync(user, HttpMethod.Post, "/api/review/grade", new
            {
                sourceType = "lesson_check",
                sourceId,
                sourceKey,
                rating = 3,
                version = (int?)null,
            });
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        // Sửa nội dung bài đã xong: thẻ hiện chữ mới nhưng giữ lịch ôn cũ (version = 1).
        await using (var db = Database.CreateContext())
        {
            await db.Items.Where(i => i.Id == doneItemId)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.DescriptionMd, updatedLessonMd), Ct);
            await db.ReviewCards.Where(c => c.UserId == user.Id && c.SourceId == doneItemId && c.SourceKey == "1")
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.NextReviewAt, BaseTime.AddMinutes(-5)), Ct);
        }

        var updatedDue = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=10&sourceType=lesson_check");
        var firstCard = updatedDue.GetProperty("cards").EnumerateArray().First();
        Assert.Equal("1", firstCard.GetProperty("sourceKey").GetString());
        Assert.Equal(1, firstCard.GetProperty("version").GetInt32());
        Assert.Equal("Câu hỏi một mới?", firstCard.GetProperty("prompt").GetString());
        Assert.Equal("Đáp án một mới.", firstCard.GetProperty("answer").GetString());
    }

    [Fact]
    public async Task Nhan_mat_sau_error_log_doi_theo_ngon_ngu_request()
    {
        var user = await AddAccountAsync();
        await SeedErrorLogAsync(user.Id, "Timeout DB", "Chưa có index", "Thêm index ghép", BaseTime);

        var viDue = await OkWithLanguageAsync(user, HttpMethod.Get, "/api/review/due?limit=5&sourceType=error_log", "vi");
        var viAnswer = viDue.GetProperty("cards")[0].GetProperty("answer").GetString();
        Assert.Equal("Nguyên nhân: Chưa có index\n\nCách sửa: Thêm index ghép", viAnswer);

        var enDue = await OkWithLanguageAsync(user, HttpMethod.Get, "/api/review/due?limit=5&sourceType=error_log", "en");
        var enAnswer = enDue.GetProperty("cards")[0].GetProperty("answer").GetString();
        Assert.Equal("Root cause: Chưa có index\n\nFix: Thêm index ghép", enAnswer);
    }

    [Fact]
    public async Task Nguoi_a_khong_thay_va_khong_cham_duoc_the_cua_nguoi_b_o_moi_nguon()
    {
        var userA = await AddAccountAsync();
        var userB = await AddAccountAsync();

        var bErrorId = await SeedErrorLogAsync(userB.Id, "Lỗi riêng của B", "Nguyên nhân của B", "Cách sửa của B", BaseTime);
        await SeedErrorLogAsync(userB.Id, "Lỗi dở của B", null, " ", BaseTime);

        var bPlayTree = await SeedTreeAsync(userB.Id, "Tiếng Trung B", ["Bốn thanh B"]);
        var bPlayItemId = bPlayTree["Bốn thanh B"];
        var bLessonTree = await SeedTreeAsync(userB.Id, "Fullstack B", ["Bài B đã xong"]);
        var bLessonItemId = bLessonTree["Bài B đã xong"];

        await using (var db = Database.CreateContext())
        {
            await db.Items.Where(i => i.Id == bPlayItemId)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.PlayKey, PlayPolicy.ToneTrack), Ct);

            await db.Roadmaps.Where(r => r.Id == bLessonTree.RoadmapId)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.TemplateId, "fullstack-dotnet"), Ct);

            await db.Items.Where(i => i.Id == bLessonItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddHours(-1))
                    .SetProperty(i => i.DescriptionMd, "# Thử nhanh\n\n1. Câu của B?\n\n**Đáp án:**\n\n1. Đáp án của B."), Ct);
        }

        await OkAsync(userB, HttpMethod.Put, $"/api/items/{bPlayItemId}/plays/{Guid.CreateVersion7()}", new
        {
            results = new[] { new { key = "ma2", misses = 2 } },
            track = new[] { 0, 50, 100 },
        });

        var queueA = await OkAsync(userA, HttpMethod.Get, "/api/review/due?limit=50");
        Assert.Equal(0, queueA.GetProperty("dueCount").GetInt32());
        Assert.Equal(0, queueA.GetProperty("newCount").GetInt32());
        Assert.Equal(0, queueA.GetProperty("incompleteErrorLogCount").GetInt32());
        Assert.Equal(0, queueA.GetProperty("cards").GetArrayLength());

        foreach (var (sourceType, sourceId, sourceKey) in new[]
        {
            ("error_log", bErrorId, ""),
            ("play_mistake", bPlayItemId, "tone-track:ma2"),
            ("lesson_check", bLessonItemId, "1"),
        })
        {
            using var res = await SendAsync(userA, HttpMethod.Post, "/api/review/grade", new
            {
                sourceType,
                sourceId,
                sourceKey,
                rating = 3,
                version = (int?)null,
            });
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await using (var db = Database.CreateContext())
        {
            Assert.False(await db.ReviewCards.AnyAsync(c => c.UserId == userA.Id, Ct));
            Assert.False(await db.ReviewLogs.AnyAsync(l => l.UserId == userA.Id, Ct));
        }
    }

    [Fact]
    public async Task Tham_so_khong_hop_le_tra_400_validation_failed()
    {
        var user = await AddAccountAsync();
        using var badLimit = await SendAsync(user, HttpMethod.Get, "/api/review/due?limit=51");
        await ProblemAssert.IsAsync(badLimit, HttpStatusCode.BadRequest, "validation_failed");

        using var badZone = await SendAsync(user, HttpMethod.Get, "/api/review/due?tz=UTC%2B7");
        await ProblemAssert.IsAsync(badZone, HttpStatusCode.BadRequest, "validation_failed");

        using var badConflict = await SendAsync(user, HttpMethod.Get, $"/api/review/due?noteId={Guid.CreateVersion7()}&sourceType=error_log");
        await ProblemAssert.IsAsync(badConflict, HttpStatusCode.BadRequest, "validation_failed");

        using var badRating = await SendAsync(user, HttpMethod.Post, "/api/review/grade", new
        {
            sourceType = "error_log",
            sourceId = Guid.CreateVersion7(),
            sourceKey = "",
            rating = 5,
            version = (int?)null,
        });
        await ProblemAssert.IsAsync(badRating, HttpStatusCode.BadRequest, "validation_failed");
    }

    // Bỏ lọc RoadmapId trong GetDueAsync, hoặc đếm gộp các khóa, thì đỏ.
    [Fact]
    public async Task Moi_khoa_la_mot_bo_on_rieng_loc_va_dem_dung_khoa_cua_chinh_minh()
    {
        var user = await AddAccountAsync();
        var sql = await SeedTreeAsync(user.Id, "Fullstack .NET", ["Khóa ngoại"]);
        var chinese = await SeedTreeAsync(user.Id, "Tiếng Trung", ["Bốn thanh"]);
        var sqlLogId = await SeedErrorLogAsync(user.Id, "FK lỗi khi migrate", "Thiếu index", null, BaseTime.AddDays(-2));
        var chineseLogId = await SeedErrorLogAsync(user.Id, "Đọc nhầm mǎ", "Lẫn thanh 3", null, BaseTime.AddDays(-1));
        await SeedErrorLogAsync(user.Id, "Lỗi không gắn bài", "Chưa rõ", null, BaseTime.AddHours(-5));
        await using (var db = Database.CreateContext())
        {
            await db.ErrorLogs.Where(e => e.Id == sqlLogId)
                .ExecuteUpdateAsync(s => s.SetProperty(e => e.ItemId, sql["Khóa ngoại"]), Ct);
            await db.ErrorLogs.Where(e => e.Id == chineseLogId)
                .ExecuteUpdateAsync(s => s.SetProperty(e => e.ItemId, chinese["Bốn thanh"]), Ct);
        }

        var due = await OkAsync(user, HttpMethod.Get, $"/api/review/due?limit=10&roadmapId={chinese.RoadmapId}");
        var card = Assert.Single(due.GetProperty("cards").EnumerateArray());
        Assert.Equal(chineseLogId, card.GetProperty("sourceId").GetGuid());
        Assert.Equal(3, due.GetProperty("newCount").GetInt32());

        // Lỗi không gắn bài vẫn có trong hàng đợi chung nhưng không thuộc bộ nào.
        var decks = due.GetProperty("decks").EnumerateArray().ToDictionary(d => d.GetProperty("roadmapId").GetGuid());
        Assert.Equal(2, decks.Count);
        Assert.Equal(1, decks[sql.RoadmapId].GetProperty("newCount").GetInt32());
        Assert.Equal(0, decks[sql.RoadmapId].GetProperty("dueCount").GetInt32());

        var other = await AddAccountAsync();
        var foreign = await OkAsync(other, HttpMethod.Get, $"/api/review/due?limit=10&roadmapId={chinese.RoadmapId}");
        Assert.Empty(foreign.GetProperty("cards").EnumerateArray());
        Assert.Empty(foreign.GetProperty("decks").EnumerateArray());

        using var bad = await SendAsync(user, HttpMethod.Get, "/api/review/due?roadmapId=abc");
        await ProblemAssert.IsAsync(bad, HttpStatusCode.BadRequest, "validation_failed");
    }

    // Sổ tay tự ghi: bỏ lọc theo người dùng hay theo khóa, hoặc coi câu chưa từng sai là lỗi, thì đỏ.
    [Fact]
    public async Task So_tay_tu_gom_bai_da_xong_va_cau_tung_sai_cua_dung_khoa()
    {
        const string lesson = """
            Khóa ngoại giữ cho hai bảng luôn khớp nhau.

            # Những chỗ hay sai

            - **Quên tạo index.** Xóa dòng cha sẽ chậm.

            # Thử nhanh

            1. Câu một?
            2. Câu hai?

            **Đáp án:**

            1. Đáp án một.
            2. Đáp án hai.
            """;
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Tiếng Trung", ["Bài đã xong", "Bài chưa xong"]);
        var other = await SeedTreeAsync(user.Id, "Khóa khác", ["Bài khóa khác"]);
        var doneId = tree["Bài đã xong"];
        await using (var db = Database.CreateContext())
        {
            await db.Roadmaps.Where(r => r.Id == tree.RoadmapId).ExecuteUpdateAsync(s => s.SetProperty(r => r.TemplateId, "chinese"), Ct);
            await db.Items.Where(i => i.Id == doneId || i.Id == other["Bài khóa khác"])
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.Status, ItemStatus.Done)
                    .SetProperty(i => i.CompletedAt, BaseTime.AddHours(-2))
                    .SetProperty(i => i.PlayKey, PlayPolicy.ToneTrack)
                    .SetProperty(i => i.DescriptionMd, lesson), Ct);
        }

        var noteId = await SeedNoteAsync(user.Id, doneId, "Ghi chú của bài");
        await OkAsync(user, HttpMethod.Put, $"/api/items/{doneId}/plays/{Guid.CreateVersion7()}", new
        {
            results = new[] { new { key = "ma1", misses = 0 }, new { key = "ma2", misses = 2 } },
            track = new[] { 0, 50, 100 },
        });
        await GradeAsync("lesson_check", "1", 1);

        var book = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{tree.RoadmapId}/notebook");
        var page = Assert.Single(book.GetProperty("lessons").EnumerateArray());
        Assert.Equal(doneId, page.GetProperty("itemId").GetGuid());
        Assert.Equal("Khóa ngoại giữ cho hai bảng luôn khớp nhau.", page.GetProperty("intro").GetString());
        Assert.Equal("Quên tạo index", Assert.Single(page.GetProperty("pitfalls").EnumerateArray()).GetProperty("lead").GetString());
        Assert.Equal(noteId, Assert.Single(page.GetProperty("notes").EnumerateArray()).GetProperty("id").GetGuid());

        // Câu hai chưa từng chấm Quên, ma1 chơi đúng: cả hai không phải lỗi.
        var mistakes = book.GetProperty("mistakes").EnumerateArray().ToList();
        Assert.Equal(["lesson_check", "play_mistake"], mistakes.Select(m => m.GetProperty("sourceType").GetString()).Order(StringComparer.Ordinal));
        Assert.All(mistakes, m => Assert.False(m.GetProperty("isRemembered").GetBoolean()));
        Assert.All(mistakes, m => Assert.Equal(doneId, m.GetProperty("itemId").GetGuid()));

        // Nhớ lại được thì câu chuyển sang nhóm đã nhớ, không biến mất.
        await GradeAsync("play_mistake", "tone-track:ma2", 4);
        var after = (await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{tree.RoadmapId}/notebook")).GetProperty("mistakes").EnumerateArray().ToList();
        Assert.Equal([false, true], after.Select(m => m.GetProperty("isRemembered").GetBoolean()));
        Assert.Equal("play_mistake", after[1].GetProperty("sourceType").GetString());

        var stranger = await AddAccountAsync();
        using var foreign = await SendAsync(stranger, HttpMethod.Get, $"/api/roadmaps/{tree.RoadmapId}/notebook");
        await ProblemAssert.IsAsync(foreign, HttpStatusCode.NotFound, "not_found");

        Task<JsonElement> GradeAsync(string sourceType, string sourceKey, int rating) =>
            OkAsync(user, HttpMethod.Post, "/api/review/grade", new { sourceType, sourceId = doneId, sourceKey, rating, version = (int?)null });
    }

    private async Task<JsonElement> OkWithLanguageAsync(
        Account account, HttpMethod method, string path, string acceptLanguage, object? body = null)
    {
        using var res = await SendWithLanguageAsync(account, method, path, acceptLanguage, body);
        var text = await res.Content.ReadAsStringAsync(Ct);
        Assert.True(res.IsSuccessStatusCode, $"{method} {path} ({acceptLanguage}) trả {(int)res.StatusCode}: {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private async Task<HttpResponseMessage> SendWithLanguageAsync(
        Account account, HttpMethod method, string path, string acceptLanguage, object? body = null)
    {
        using var client = Host.Api.CreateBffClient(clientIp: "10.27.0.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", account.Token);
        client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        using var request = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await client.SendAsync(request, Ct);
    }

    private async Task<Guid> SeedErrorLogAsync(
        Guid userId, string symptom, string? rootCause, string? fix, DateTimeOffset createdAt)
    {
        var log = new ErrorLog
        {
            UserId = userId,
            Symptom = symptom,
            RootCauseMd = rootCause,
            FixMd = fix,
            CreatedAt = createdAt,
            UpdatedAt = createdAt,
        };
        await using var db = Database.CreateContext();
        db.ErrorLogs.Add(log);
        await db.SaveChangesAsync(Ct);
        return log.Id;
    }
}
