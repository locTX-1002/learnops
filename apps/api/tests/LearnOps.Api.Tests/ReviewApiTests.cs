using System.Net;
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

        await RestoreOkAsync(user, "error_log", errorId);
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
        await OkAsync(user, HttpMethod.Delete, $"/api/trash/error_log/{errorId}");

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
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.PlayKey, PlayPolicy.ToneTrack), Ct);
        }

        var playBody = new
        {
            results = new[]
            {
                new { key = "ma1", misses = 0 },
                new { key = "ma2", misses = 2 },
            },
            track = new[] { 0, 50, 100 },
        };
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", playBody);
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", playBody);

        var due = await OkAsync(user, HttpMethod.Get, "/api/review/due?limit=5&sourceType=play_mistake");
        var cards = due.GetProperty("cards").EnumerateArray().ToList();
        Assert.Single(cards);
        Assert.Equal("play_mistake", cards[0].GetProperty("sourceType").GetString());
        Assert.Equal(itemId, cards[0].GetProperty("sourceId").GetGuid());
        Assert.Equal("tone-track:ma2", cards[0].GetProperty("sourceKey").GetString());
    }

    [Fact]
    public async Task Tham_so_khong_hop_le_tra_400_validation_failed()
    {
        var user = await AddAccountAsync();
        using var badLimit = await SendAsync(user, HttpMethod.Get, "/api/review/due?limit=51");
        await ProblemAssert.IsAsync(badLimit, HttpStatusCode.BadRequest, "validation_failed");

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
