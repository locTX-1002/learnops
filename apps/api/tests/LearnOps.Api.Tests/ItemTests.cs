using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-03, FR-14, UC-07, BR-19, BR-21, BR-23, BR-27, BR-30, NFR-02, NFR-07, TC-11b, TC-12, TC-15, TC-20, TC-81, TC-98, TC-169, TC-171, TC-176, TC-177.
public sealed class ItemTests : IClassFixture<ItemTests.ItemHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly ItemHost host;

    public ItemTests(ItemHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Tao_muc_voi_mo_ta_chuoi_rong_nhat_ky_ghi_has_description_false()
    {
        // Đổi HasDescription thành descriptionMd is not null trong ItemService.CreateAsync thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Mô tả rỗng", BaseTime);
        var weekId = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");

        Guid itemId;
        using (var res = await PostItemAsync(token, weekId, new { title = "Mục mô tả rỗng", descriptionMd = "" }))
        {
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            itemId = body.GetProperty("id").GetGuid();
        }

        await using var db = database.CreateContext();
        var stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
        Assert.Equal("", stored.DescriptionMd);

        var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == itemId, Ct);
        using var afterDoc = JsonDocument.Parse(log.After!);
        Assert.False(afterDoc.RootElement.GetProperty("hasDescription").GetBoolean());
    }

    [Fact]
    public async Task TC11b_Them_va_sua_muc_kiem_bien_ten_mo_ta_link_va_http_abc()
    {
        // Đổi nới biên title/description/url, chấp nhận scheme khác http/https hoặc bỏ kiểm host (http:abc) thì đỏ.
        var userPost = await database.AddUserAsync(Ct);
        var userPatch = await database.AddUserAsync(Ct);
        var tokenPost = await CreateAccessTokenAsync(userPost.Id);
        var tokenPatch = await CreateAccessTokenAsync(userPatch.Id);

        var rPost = await SeedRoadmapAsync(userPost.Id, "Biên POST", BaseTime);
        var wPost = await SeedWeekAsync(userPost.Id, rPost, position: 1, name: "Tuần 1");

        var rPatch = await SeedRoadmapAsync(userPatch.Id, "Biên PATCH", BaseTime);
        var wPatch = await SeedWeekAsync(userPatch.Id, rPatch, position: 1, name: "Tuần 1");
        var existingItem = await SeedItemAsync(userPatch.Id, rPatch, wPatch, position: 1, "Gốc", ItemStatus.Todo, descriptionMd: "Mô tả gốc", resourceUrl: "https://example.com");

        var logsBefore = host.Logs.Lines.Count;
        var secretTitle = $"Mục Bí Mật {Guid.NewGuid():N}";
        var secretDesc = $"  Mô tả giữ khoảng trắng {Guid.NewGuid():N}  ";
        var secretUrl = $"https://learn.microsoft.com/path/{Guid.NewGuid():N}";

        // Biên hợp lệ ở POST: title 1, title 200, descriptionMd 10.000, resourceUrl 2.000.
        var createdAt = BaseTime.AddMinutes(1);
        host.Clock.SetUtcNow(createdAt);
        using (var res1 = await PostItemAsync(tokenPost, wPost, new { title = "A", descriptionMd = secretDesc, resourceUrl = secretUrl }))
        {
            Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
            var body = await res1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            var createdId = body.GetProperty("id").GetGuid();
            await using var db = database.CreateContext();
            var stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == createdId, Ct);
            Assert.Equal("A", stored.Title);
            Assert.Equal(secretDesc, stored.DescriptionMd);
            Assert.Equal(secretUrl, stored.ResourceUrl);

            // Kiểm nhật ký POST mục: không chứa nội dung mô tả gốc, chỉ ghi cờ hasDescription.
            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == createdId, Ct);
            Assert.Equal(userPost.Id, log.UserId);
            Assert.Equal(rPost, log.RoadmapId);
            Assert.Equal(ActivityEntityType.Item, log.EntityType);
            Assert.Equal(ActivityAction.Created, log.Action);
            Assert.Equal(createdAt, log.OccurredAt);
            Assert.Null(log.Before);
            Assert.NotNull(log.After);
            Assert.DoesNotContain(secretDesc, log.After, StringComparison.Ordinal);
            Assert.DoesNotContain(secretDesc.Trim(), log.After, StringComparison.Ordinal);
            using var afterDoc = JsonDocument.Parse(log.After);
            Assert.Equal(wPost, afterDoc.RootElement.GetProperty("weekId").GetGuid());
            Assert.Equal(1, afterDoc.RootElement.GetProperty("position").GetInt32());
            Assert.Equal("A", afterDoc.RootElement.GetProperty("title").GetString());
            Assert.Equal("todo", afterDoc.RootElement.GetProperty("status").GetString());
            Assert.Equal(secretUrl, afterDoc.RootElement.GetProperty("resourceUrl").GetString());
            Assert.True(afterDoc.RootElement.GetProperty("hasDescription").GetBoolean());
        }

        var title200 = new string('t', 200);
        var desc10000 = new string('d', 10_000);
        var url2000 = "https://example.com/" + new string('u', 2_000 - "https://example.com/".Length);
        Assert.Equal(2_000, url2000.Length);

        using (var resMax = await PostItemAsync(tokenPost, wPost, new { title = title200, descriptionMd = desc10000, resourceUrl = url2000 }))
        {
            Assert.Equal(HttpStatusCode.Created, resMax.StatusCode);
        }

        using (var resHttp = await PostItemAsync(tokenPost, wPost, new { title = secretTitle, resourceUrl = "http://example.com/docs" }))
        {
            Assert.Equal(HttpStatusCode.Created, resHttp.StatusCode);
            var httpItemId = (await resHttp.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
            await using var db = database.CreateContext();
            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == httpItemId, Ct);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.False(afterDoc.RootElement.GetProperty("hasDescription").GetBoolean());
        }

        // NFR-07: không ghi tên mục, mô tả, link vào log ứng dụng.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains(secretTitle, StringComparison.Ordinal)
            || line.Contains(secretDesc.Trim(), StringComparison.Ordinal)
            || line.Contains(secretUrl, StringComparison.Ordinal));

        // Biên lỗi ở POST và PATCH.
        foreach (var badTitleJson in new[] { "\"\"", "\"   \"", "null", $"\"{new string('x', 201)}\"" })
        {
            using var postBad = await PostItemJsonAsync(tokenPost, wPost, $"{{\"title\":{badTitleJson}}}");
            var postBody = await ProblemAssert.IsAsync(postBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(postBody.GetProperty("errors").TryGetProperty("title", out _));

            using var patchBad = await PatchItemJsonAsync(tokenPatch, existingItem, $"{{\"title\":{badTitleJson},\"version\":0}}");
            var patchBody = await ProblemAssert.IsAsync(patchBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(patchBody.GetProperty("errors").TryGetProperty("title", out _));
        }

        foreach (var badDesc in new[] { new string('m', 10_001), "abc\0def" })
        {
            using var postBad = await PostItemAsync(tokenPost, wPost, new { title = "Hợp lệ", descriptionMd = badDesc });
            var postBody = await ProblemAssert.IsAsync(postBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(postBody.GetProperty("errors").TryGetProperty("descriptionMd", out _));

            using var patchBad = await PatchItemAsync(tokenPatch, existingItem, new { descriptionMd = badDesc, version = 0 });
            var patchBody = await ProblemAssert.IsAsync(patchBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(patchBody.GetProperty("errors").TryGetProperty("descriptionMd", out _));
        }

        var badUrls = new[]
        {
            "khong-phai-url",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "ftp://example.com/file",
            "http:abc",
            "http:///abc",
            "https://example.com/" + new string('u', 2_001 - "https://example.com/".Length),
        };
        foreach (var badUrl in badUrls)
        {
            using var postBad = await PostItemAsync(tokenPost, wPost, new { title = "Hợp lệ", resourceUrl = badUrl }, acceptLanguage: "vi");
            var postBody = await ProblemAssert.IsAsync(postBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(postBody.GetProperty("errors").TryGetProperty("resourceUrl", out _));

            using var patchBad = await PatchItemAsync(tokenPatch, existingItem, new { resourceUrl = badUrl, version = 0 }, acceptLanguage: "en");
            var patchBody = await ProblemAssert.IsAsync(patchBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(patchBody.GetProperty("errors").TryGetProperty("resourceUrl", out _));
        }

        using (var urlMsgVi = await PostItemAsync(tokenPost, wPost, new { title = "Hợp lệ", resourceUrl = "javascript:alert(1)" }, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(urlMsgVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Link chỉ nhận http hoặc https.", body.GetProperty("errors").GetProperty("resourceUrl").EnumerateArray().Select(x => x.GetString()));
        }

        // Biên hợp lệ ở PATCH: title 1, 200; descriptionMd 10.000; resourceUrl 2.000.
        using (var patchOk = await PatchItemAsync(tokenPatch, existingItem, new { title = "B", descriptionMd = desc10000, resourceUrl = url2000, version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, patchOk.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(3, await db.Items.AsNoTracking().CountAsync(i => i.UserId == userPost.Id, Ct));
            var stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == existingItem, Ct);
            Assert.Equal("B", stored.Title);
            Assert.Equal(desc10000, stored.DescriptionMd);
            Assert.Equal(url2000, stored.ResourceUrl);
            Assert.Equal(1, stored.RowVersion);
        }
    }

    [Fact]
    public async Task TC12_TC15_Them_va_sua_muc_tra_phan_tram_khop_chi_tiet_lo_trinh()
    {
        // Đổi công thức tính %, đếm in_progress là done, đếm nhầm tuần đã xóa hoặc làm tròn lên thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-12-15", BaseTime);
        var w1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var w2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");
        await SeedWeekAsync(user.Id, roadmapId, position: 3, name: "Rỗng");
        var trashedWeek = await SeedWeekAsync(user.Id, roadmapId, position: 4, name: "Đã xóa", deletedAt: BaseTime);

        var m1 = await SeedItemAsync(user.Id, roadmapId, w1, position: 1, "M1", ItemStatus.Todo);
        var m2 = await SeedItemAsync(user.Id, roadmapId, w1, position: 2, "M2", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, w2, position: 1, "M3", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, w2, position: 2, "M4", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, trashedWeek, position: 1, "Đã xóa xong", ItemStatus.Done);

        // Đánh dấu M1 = done (tại BaseTime + 1m), M2 = in_progress.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var doneRes = await PatchItemAsync(token, m1, new { status = "done", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, doneRes.StatusCode);
            var body = await doneRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(50, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(25, body.GetProperty("roadmapPercent").GetInt32());
        }

        using (var ipRes = await PatchItemAsync(token, m2, new { status = "in_progress", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, ipRes.StatusCode);
            var body = await ipRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(50, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(25, body.GetProperty("roadmapPercent").GetInt32());
        }

        // Khớp trang chi tiết lộ trình.
        await AssertProgressMatchesDetailAsync(token, roadmapId, w1, expectedWeekPercent: 50, expectedRoadmapPercent: 25);

        // Đổi tên M1 -> vẫn done, giữ completed_at.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var renameRes = await PatchItemAsync(token, m1, new { title = "M1 mới", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, renameRes.StatusCode);
            var body = await renameRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("done", body.GetProperty("status").GetString());
            Assert.Equal(50, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(25, body.GetProperty("roadmapPercent").GetInt32());
        }

        // Thêm M5 vào tuần 1 -> tuần 1 có 1/3 = 33%, lộ trình có 1/5 = 20%.
        Guid m5;
        using (var addRes = await PostItemAsync(token, w1, new { title = "M5" }))
        {
            Assert.Equal(HttpStatusCode.Created, addRes.StatusCode);
            var body = await addRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            m5 = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/items/{m5}", addRes.Headers.Location?.OriginalString);
            Assert.Equal(3, body.GetProperty("position").GetInt32());
            Assert.Equal("todo", body.GetProperty("status").GetString());
            Assert.Equal(0, body.GetProperty("version").GetInt32());
            Assert.Equal(0, body.GetProperty("noteCount").GetInt32());
            Assert.Equal(0, body.GetProperty("errorLogCount").GetInt32());
            Assert.Equal(33, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(20, body.GetProperty("roadmapPercent").GetInt32());
        }

        await AssertProgressMatchesDetailAsync(token, roadmapId, w1, expectedWeekPercent: 33, expectedRoadmapPercent: 20);

        // Kiểm làm tròn xuống 2/3 = 66% (không phải 67%).
        var r2 = await SeedRoadmapAsync(user.Id, "2/3", BaseTime);
        var wr2 = await SeedWeekAsync(user.Id, r2, position: 1, name: "Tuần 1");
        var i1 = await SeedItemAsync(user.Id, r2, wr2, position: 1, "1", ItemStatus.Done);
        var i2 = await SeedItemAsync(user.Id, r2, wr2, position: 2, "2", ItemStatus.Todo);
        await SeedItemAsync(user.Id, r2, wr2, position: 3, "3", ItemStatus.Todo);
        using (var res = await PatchItemAsync(token, i2, new { status = "done", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(66, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(66, body.GetProperty("roadmapPercent").GetInt32());
        }

        await using var db = database.CreateContext();
        var m1Stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == m1, Ct);
        Assert.Equal(ItemStatus.Done, m1Stored.Status);
        Assert.Equal(BaseTime.AddMinutes(1), m1Stored.CompletedAt);
        Assert.Equal(ItemStatus.Done, (await db.Items.AsNoTracking().SingleAsync(i => i.Id == i1, Ct)).Status);
    }

    [Fact]
    public async Task TC169_Ca_4_API_cap_nhat_updated_at_va_khong_doi_gi_thi_khong()
    {
        // Đổi bỏ cập nhật roadmaps.updated_at ở bất kỳ API nào trong 4 API hoặc vẫn cập nhật khi không đổi gì thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var l1 = await SeedRoadmapAsync(user.Id, "L1", BaseTime, structureVersion: 0);
        var l2 = await SeedRoadmapAsync(user.Id, "L2", BaseTime.AddSeconds(1), structureVersion: 0);

        // 1. POST /api/roadmaps/{id}/weeks
        host.Clock.SetUtcNow(BaseTime.AddSeconds(10));
        Guid weekId;
        using (var r = await PostWeekAsync(token, l1, new { name = "Tuần 1", structureVersion = 0 }))
        {
            Assert.Equal(HttpStatusCode.Created, r.StatusCode);
            weekId = (await r.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        await AssertFirstRoadmapAsync(token, l1, BaseTime.AddSeconds(10));

        // Đẩy L2 lên đầu rồi PATCH /api/weeks/{id}.
        await BumpRoadmapAsync(token, l2, BaseTime.AddSeconds(20));
        host.Clock.SetUtcNow(BaseTime.AddSeconds(30));
        using (var r = await PatchWeekAsync(token, weekId, new { name = "Tuần 1 mới", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        }

        await AssertFirstRoadmapAsync(token, l1, BaseTime.AddSeconds(30));

        // Đẩy L2 lên đầu rồi POST /api/weeks/{id}/items.
        await BumpRoadmapAsync(token, l2, BaseTime.AddSeconds(40));
        host.Clock.SetUtcNow(BaseTime.AddSeconds(50));
        Guid itemId;
        using (var r = await PostItemAsync(token, weekId, new { title = "Mục 1" }))
        {
            Assert.Equal(HttpStatusCode.Created, r.StatusCode);
            itemId = (await r.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        await AssertFirstRoadmapAsync(token, l1, BaseTime.AddSeconds(50));

        // Đẩy L2 lên đầu rồi PATCH /api/items/{id}.
        await BumpRoadmapAsync(token, l2, BaseTime.AddSeconds(60));
        host.Clock.SetUtcNow(BaseTime.AddSeconds(70));
        using (var r = await PatchItemAsync(token, itemId, new { status = "done", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        }

        await AssertFirstRoadmapAsync(token, l1, BaseTime.AddSeconds(70));

        // Đẩy L2 lên đầu rồi gửi no-op cả tuần lẫn mục -> L2 vẫn đứng đầu, L1.updated_at vẫn là +70s.
        await BumpRoadmapAsync(token, l2, BaseTime.AddSeconds(80));
        host.Clock.SetUtcNow(BaseTime.AddSeconds(90));
        using (var noopWeek = await PatchWeekAsync(token, weekId, new { name = "Tuần 1 mới", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, noopWeek.StatusCode);
        }

        using (var noopItem = await PatchItemAsync(token, itemId, new { status = "done", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, noopItem.StatusCode);
        }

        await AssertFirstRoadmapAsync(token, l2, BaseTime.AddSeconds(80));
        await using var db = database.CreateContext();
        Assert.Equal(BaseTime.AddSeconds(70), (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == l1, Ct)).UpdatedAt);
    }

    [Fact]
    public async Task TC171_a_b_c_d_Sua_muc_completed_at_null_bo_truong_khong_doi_gi_va_400()
    {
        // Đổi ghi đè completed_at khi gửi lại done, nhầm null với bỏ trường, chép mô tả vào nhật ký hoặc sai số dòng nhật ký thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-171", BaseTime);
        var weekId = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var itemId = await SeedItemAsync(
            user.Id, roadmapId, weekId, position: 1, "Ban đầu", ItemStatus.Todo,
            descriptionMd: "Mô tả ban đầu bí mật", resourceUrl: "https://example.com/1");

        // (a1) todo -> done tại t1: ghi completed_at = t1, 1 dòng status_changed.
        var t1 = BaseTime.AddSeconds(10);
        host.Clock.SetUtcNow(t1);
        using (var r = await PatchItemAsync(token, itemId, new { status = "done", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("done", body.GetProperty("status").GetString());
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Equal(t1, item.CompletedAt);
            Assert.Equal(1, item.RowVersion);
            var logs = await db.ActivityLogs.AsNoTracking().Where(l => l.EntityId == itemId).ToListAsync(Ct);
            Assert.Single(logs);
            Assert.Equal(ActivityAction.StatusChanged, logs[0].Action);
        }

        // (a2) Đổi tên + gửi lại done tại t2: giữ completed_at = t1, đúng 1 dòng updated.
        var t2 = BaseTime.AddSeconds(20);
        host.Clock.SetUtcNow(t2);
        using (var r = await PatchItemAsync(token, itemId, new { title = "Tên 2", status = "done", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Equal(t1, item.CompletedAt);
            Assert.Equal(2, item.RowVersion);
            var logs = await db.ActivityLogs.AsNoTracking().Where(l => l.EntityId == itemId && l.OccurredAt == t2).ToListAsync(Ct);
            Assert.Single(logs);
            Assert.Equal(ActivityAction.Updated, logs[0].Action);
        }

        // (a3) Đổi tên + done -> todo tại t3: xóa completed_at, ghi đúng 2 dòng (updated + status_changed).
        var t3 = BaseTime.AddSeconds(30);
        host.Clock.SetUtcNow(t3);
        using (var r = await PatchItemAsync(token, itemId, new { title = "Tên 3", status = "todo", version = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("todo", body.GetProperty("status").GetString());
            Assert.Equal(3, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Null(item.CompletedAt);
            Assert.Equal(3, item.RowVersion);
            var logs = await db.ActivityLogs.AsNoTracking().Where(l => l.EntityId == itemId && l.OccurredAt == t3).ToListAsync(Ct);
            Assert.Equal(2, logs.Count);
            Assert.Contains(logs, l => l.Action == ActivityAction.Updated);
            Assert.Contains(logs, l => l.Action == ActivityAction.StatusChanged);
        }

        // (a4) Đổi mô tả tại t4: nhật ký KHÔNG chép nội dung mô tả.
        var t4 = BaseTime.AddSeconds(40);
        host.Clock.SetUtcNow(t4);
        const string newSecretDesc = "Nội dung markdown rất riêng tư 987654";
        using (var r = await PatchItemAsync(token, itemId, new { descriptionMd = newSecretDesc, version = 3 }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var logs = await db.ActivityLogs.AsNoTracking().Where(l => l.EntityId == itemId && l.OccurredAt == t4).ToListAsync(Ct);
            Assert.Single(logs);
            Assert.Equal(ActivityAction.Updated, logs[0].Action);
            Assert.DoesNotContain(newSecretDesc, logs[0].After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain("Mô tả ban đầu bí mật", logs[0].Before ?? "", StringComparison.Ordinal);
        }

        // (b) Bỏ trường giữ nguyên; null xóa trắng; resourceUrl "" xóa trắng.
        var t5 = BaseTime.AddSeconds(50);
        host.Clock.SetUtcNow(t5);
        using (var omitRes = await PatchItemJsonAsync(token, itemId, "{\"title\":\"Tên 4\",\"version\":4}"))
        {
            Assert.Equal(HttpStatusCode.OK, omitRes.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Equal(newSecretDesc, item.DescriptionMd);
            Assert.Equal("https://example.com/1", item.ResourceUrl);
        }

        using (var nullRes = await PatchItemJsonAsync(token, itemId, "{\"descriptionMd\":null,\"resourceUrl\":null,\"version\":5}"))
        {
            Assert.Equal(HttpStatusCode.OK, nullRes.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Null(item.DescriptionMd);
            Assert.Null(item.ResourceUrl);
        }

        // Kiểm riêng xóa resourceUrl đang có giá trị bằng chuỗi rỗng "" (tránh xanh giả khi DB đã là null).
        var itemWithUrl = await SeedItemAsync(
            user.Id, roadmapId, weekId, position: 2, "Có link", ItemStatus.Todo,
            resourceUrl: "https://example.com/clear-me", rowVersion: 3);
        using (var clearUrlRes = await PatchItemJsonAsync(token, itemWithUrl, "{\"resourceUrl\":\"\",\"version\":3}"))
        {
            Assert.Equal(HttpStatusCode.OK, clearUrlRes.StatusCode);
            var body = await clearUrlRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(4, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemWithUrl, Ct);
            Assert.Null(item.ResourceUrl);
            Assert.Equal(4, item.RowVersion);
        }

        // (c) Không đổi gì (kể cả gửi version cũ = 1) -> 200 kèm version hiện tại = 6, không ghi DB.
        var t6 = BaseTime.AddSeconds(60);
        host.Clock.SetUtcNow(t6);
        var logCountBeforeNoop = 0;
        await using (var db = database.CreateContext())
        {
            logCountBeforeNoop = await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == itemId, Ct);
        }

        using (var noopRes = await PatchItemJsonAsync(token, itemId, "{\"title\":\"  Tên 4  \",\"descriptionMd\":null,\"resourceUrl\":\"\",\"status\":\"todo\",\"version\":1}"))
        {
            Assert.Equal(HttpStatusCode.OK, noopRes.StatusCode);
            var body = await noopRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(6, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
            Assert.Equal(6, item.RowVersion);
            Assert.Equal(t5, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).UpdatedAt);
            Assert.Equal(logCountBeforeNoop, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == itemId, Ct));
        }

        // (d) Các body 400: chỉ version; title null; status null; trạng thái lạ; thiếu version; version -1.
        foreach (var badJson in new[]
        {
            "{\"version\":6}",
            "{\"title\":null,\"version\":6}",
            "{\"status\":null,\"version\":6}",
            "{\"status\":\"invalid\",\"version\":6}",
            "{\"status\":\"DONE\",\"version\":6}",
            "{\"status\":\"0\",\"version\":6}",
            "{\"title\":\"Thiếu version\"}",
            "{\"title\":\"Âm\",\"version\":-1}",
        })
        {
            using var res = await PatchItemJsonAsync(token, itemId, badJson);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    [Fact]
    public async Task TC20_TC81_Sua_muc_xung_dot_tra_409_va_hai_muc_khac_nhau_deu_200()
    {
        // Đổi kiểm version theo cả lộ trình/tuần thay vì từng mục hoặc bỏ currentVersion trong 409 thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Xung đột mục", BaseTime);
        var weekId = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var m1 = await SeedItemAsync(user.Id, roadmapId, weekId, position: 1, "M1", ItemStatus.Todo, rowVersion: 2);
        var m2 = await SeedItemAsync(user.Id, roadmapId, weekId, position: 2, "M2", ItemStatus.Todo, rowVersion: 2);

        // Hai tab sửa 1 mục.
        using (var tab1 = await PatchItemAsync(token, m1, new { title = "M1 tab 1", version = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, tab1.StatusCode);
            var body = await tab1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(3, body.GetProperty("version").GetInt32());
        }

        using (var tab2 = await PatchItemAsync(token, m1, new { title = "M1 tab 2", version = 2 }, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(tab2, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(3, body.GetProperty("currentVersion").GetInt32());
            Assert.Equal("Dữ liệu vừa thay đổi ở nơi khác", body.GetProperty("title").GetString());
        }

        // Sửa M2 với version 2 (cùng version ban đầu của M1) vẫn thành công.
        using (var m2Res = await PatchItemAsync(token, m2, new { title = "M2 tab 2", version = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, m2Res.StatusCode);
            var body = await m2Res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(3, body.GetProperty("version").GetInt32());
        }

        await using var db = database.CreateContext();
        Assert.Equal("M1 tab 1", (await db.Items.AsNoTracking().SingleAsync(i => i.Id == m1, Ct)).Title);
        Assert.Equal("M2 tab 2", (await db.Items.AsNoTracking().SingleAsync(i => i.Id == m2, Ct)).Title);
    }

    [Fact]
    public async Task TC98_Muc_cua_nguoi_khac_trong_thung_rac_khong_ton_tai_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id hoặc bỏ lọc deleted_at (trên roadmaps/weeks/items) thì lộ tồn tại hoặc sửa được dữ liệu và đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var rA = await SeedRoadmapAsync(userA.Id, "R A", BaseTime);
        var wTrashed = await SeedWeekAsync(userA.Id, rA, position: 1, name: "W xóa", deletedAt: BaseTime);
        var mInTrashedWeek = await SeedItemAsync(userA.Id, rA, wTrashed, position: 1, "M trong W xóa", ItemStatus.Todo);
        var wLive = await SeedWeekAsync(userA.Id, rA, position: 2, name: "W sống");
        var mTrashed = await SeedItemAsync(userA.Id, rA, wLive, position: 1, "M xóa", ItemStatus.Todo, deletedAt: BaseTime);

        var rB = await SeedRoadmapAsync(userB.Id, "R B", BaseTime);
        var wB = await SeedWeekAsync(userB.Id, rB, position: 1, name: "W B");
        var mB = await SeedItemAsync(userB.Id, rB, wB, position: 1, "M B", ItemStatus.Todo);

        JsonElement p1, p2, p3;
        using (var r = await PostItemAsync(tokenA, missingId, new { title = "X" }))
        {
            p1 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PostItemAsync(tokenA, wTrashed, new { title = "X" }))
        {
            p2 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PostItemAsync(tokenA, wB, new { title = "X" }))
        {
            p3 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(p1, p2);
        AssertSameProblemExceptTraceId(p1, p3);

        JsonElement u1, u2, u3, u4;
        using (var r = await PatchItemAsync(tokenA, missingId, new { title = "Mới", version = 0 }))
        {
            u1 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchItemAsync(tokenA, mTrashed, new { title = "Mới", version = 0 }))
        {
            u2 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchItemAsync(tokenA, mB, new { title = "Mới", version = 0 }))
        {
            u3 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchItemAsync(tokenA, mInTrashedWeek, new { title = "Mới", version = 0 }))
        {
            u4 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(u1, u2);
        AssertSameProblemExceptTraceId(u1, u3);
        AssertSameProblemExceptTraceId(u1, u4);

        await using var db = database.CreateContext();
        Assert.Equal("M B", (await db.Items.AsNoTracking().SingleAsync(i => i.Id == mB, Ct)).Title);
        Assert.Equal(0, await db.Items.AsNoTracking().CountAsync(i => i.WeekId == wLive, Ct));
        Assert.Equal(1, await db.Items.AsNoTracking().CountAsync(i => i.WeekId == wB, Ct));
    }

    [Fact]
    public async Task TC176_Hai_lan_them_muc_cung_luc_vi_tri_khac_nhau_va_khoa_lo_trinh_truoc_tuan()
    {
        // Đổi bỏ khóa roadmaps hoặc bỏ khóa weeks khi thêm mục thì hai mục trùng vị trí hoặc tạo được mục trong lộ trình đang xóa và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // Phần 1: hai lần thêm mục cùng lúc tất định.
        var r1 = await SeedRoadmapAsync(user.Id, "Đồng thời", BaseTime);
        var w1 = await SeedWeekAsync(user.Id, r1, position: 1, name: "Tuần 1");

        var pause = new PauseFirstInsertInterceptor("items");
        await using (var customApi = CreateCustomHost(pause))
        using (var client1 = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        using (var client2 = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            client2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var task1 = client1.PostAsJsonAsync($"/api/weeks/{w1}/items", new { title = "Mục A" }, Ct);
            try
            {
                await pause.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
                var task2 = client2.PostAsJsonAsync($"/api/weeks/{w1}/items", new { title = "Mục B" }, Ct);
                var observedLockWait = await WaitForLockOnTableAsync(database.ApiConnectionString, "roadmaps", "weeks", Ct);
                pause.Release();

                Assert.True(observedLockWait, "Request thêm mục thứ hai phải chờ khóa từ request đầu.");
                using var res1 = await task1;
                using var res2 = await task2;
                Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
                Assert.Equal(HttpStatusCode.Created, res2.StatusCode);
                var p1 = (await res1.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("position").GetInt32();
                var p2 = (await res2.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("position").GetInt32();
                Assert.Equal([1, 2], new[] { p1, p2 }.Order().ToArray());
            }
            finally
            {
                pause.Release();
            }
        }

        // Phần 2: chứng minh khóa roadmaps TRƯỚC weeks khi thêm mục.
        var r2 = await SeedRoadmapAsync(user.Id, "Xóa lộ trình lúc thêm mục", BaseTime);
        var w2 = await SeedWeekAsync(user.Id, r2, position: 1, name: "Tuần 1");

        await using var otherConn = new NpgsqlConnection(database.ApiConnectionString);
        await otherConn.OpenAsync(Ct);
        await using var tx = await otherConn.BeginTransactionAsync(Ct);
        await using (var trash = new NpgsqlCommand("UPDATE roadmaps SET deleted_at = now() WHERE id = @id", otherConn, tx))
        {
            trash.Parameters.AddWithValue("id", r2);
            Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
        }

        var addTask = PostItemAsync(token, w2, new { title = "Không được thêm" });
        var waitedOnRoadmap = await WaitForLockOnTableAsync(database.ApiConnectionString, "roadmaps", null, Ct);

        // Trong lúc request chờ khóa roadmaps, nó CHƯA được khóa tuần w2.
        await using (var checkWeekNotLocked = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE NOWAIT", otherConn, tx))
        {
            checkWeekNotLocked.Parameters.AddWithValue("id", w2);
            Assert.Equal(w2, await checkWeekNotLocked.ExecuteScalarAsync(Ct));
        }

        await tx.CommitAsync(Ct);
        Assert.True(waitedOnRoadmap, "POST thêm mục phải chờ khóa dòng roadmaps trước khi khóa tuần.");

        using (var res = await addTask)
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.Items.IgnoreQueryFilters().AsNoTracking().CountAsync(i => i.RoadmapId == r2, Ct));
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r2, Ct));

        // Phần 3: giữ khóa UPDATE trên weeks (không khóa roadmaps) để chứng minh POST thêm mục thật sự khóa weeks FOR UPDATE.
        var r3 = await SeedRoadmapAsync(user.Id, "Xóa tuần lúc thêm mục", BaseTime);
        var w3 = await SeedWeekAsync(user.Id, r3, position: 1, name: "Tuần 1");

        await using var weekConn = new NpgsqlConnection(database.ApiConnectionString);
        await weekConn.OpenAsync(Ct);
        await using var weekTx = await weekConn.BeginTransactionAsync(Ct);
        await using (var trashWeek = new NpgsqlCommand("UPDATE weeks SET deleted_at = now() WHERE id = @id", weekConn, weekTx))
        {
            trashWeek.Parameters.AddWithValue("id", w3);
            Assert.Equal(1, await trashWeek.ExecuteNonQueryAsync(Ct));
        }

        var addInDeletingWeekTask = PostItemAsync(token, w3, new { title = "Không được thêm" });
        var waitedOnWeek = await WaitForBlockedByPidAsync(database.ApiConnectionString, weekConn.ProcessID, "weeks", addInDeletingWeekTask, Ct);
        await weekTx.CommitAsync(Ct);
        Assert.True(waitedOnWeek, "POST thêm mục phải chờ khóa FOR UPDATE trên dòng weeks.");

        using (var res3 = await addInDeletingWeekTask)
        {
            await ProblemAssert.IsAsync(res3, HttpStatusCode.NotFound, "not_found");
        }

        await using var db3 = database.CreateContext();
        Assert.Equal(0, await db3.Items.IgnoreQueryFilters().AsNoTracking().CountAsync(i => i.RoadmapId == r3, Ct));
        Assert.Equal(0, await db3.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r3, Ct));
    }

    [Fact]
    public async Task TC176_Sua_muc_khoa_lo_trinh_truoc_tuan_va_muc_tra_404_khi_xoa()
    {
        // Đổi khóa weeks/items trước roadmaps hoặc bỏ khóa roadmaps ở PATCH mục thì NOWAIT lỗi 55P03 hoặc sửa được mục đã xóa và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var r = await SeedRoadmapAsync(user.Id, "Xóa lộ trình lúc sửa mục", BaseTime);
        var w = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần 1");
        var item = await SeedItemAsync(user.Id, r, w, position: 1, "Mục cũ", ItemStatus.Todo, rowVersion: 2);

        await using var otherConn = new NpgsqlConnection(database.ApiConnectionString);
        await otherConn.OpenAsync(Ct);
        await using var tx = await otherConn.BeginTransactionAsync(Ct);
        await using (var trash = new NpgsqlCommand("UPDATE roadmaps SET deleted_at = now() WHERE id = @id", otherConn, tx))
        {
            trash.Parameters.AddWithValue("id", r);
            Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
        }

        var patchTask = PatchItemAsync(token, item, new { title = "Đổi lúc xóa", status = "done", version = 2 });
        var waitedOnRoadmap = await WaitForBlockedByPidAsync(database.ApiConnectionString, otherConn.ProcessID, "roadmaps", patchTask, Ct);
        if (waitedOnRoadmap)
        {
            // Trong lúc chờ khóa roadmaps, PATCH mục chưa được giữ khóa weeks hay items.
            await using var checkWeekNotLocked = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE NOWAIT", otherConn, tx);
            checkWeekNotLocked.Parameters.AddWithValue("id", w);
            Assert.Equal(w, await checkWeekNotLocked.ExecuteScalarAsync(Ct));

            await using var checkItemNotLocked = new NpgsqlCommand("SELECT id FROM items WHERE id = @id FOR UPDATE NOWAIT", otherConn, tx);
            checkItemNotLocked.Parameters.AddWithValue("id", item);
            Assert.Equal(item, await checkItemNotLocked.ExecuteScalarAsync(Ct));
        }

        await tx.CommitAsync(Ct);
        Assert.True(waitedOnRoadmap, "PATCH sửa mục phải chờ khóa dòng roadmaps trước khi khóa tuần và mục.");

        using (var res = await patchTask)
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await using var db = database.CreateContext();
        var storedItem = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == item, Ct);
        Assert.Equal("Mục cũ", storedItem.Title);
        Assert.Equal(ItemStatus.Todo, storedItem.Status);
        Assert.Equal(2, storedItem.RowVersion);
        Assert.Equal(BaseTime, (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == r, Ct)).UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r, Ct));
    }

    [Fact]
    public async Task TC177_Ten_muc_chua_NUL_duoc_lam_sach_mo_ta_chua_NUL_tra_400()
    {
        // Đổi bỏ lọc \0 ở title/resourceUrl hoặc bỏ chặn \0 ở descriptionMd thì Postgres lỗi 22021 (500) và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "NUL mục", BaseTime);
        var weekId = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");

        Guid itemId;
        using (var created = await PostItemAsync(token, weekId, new { title = "  Mục\0 1  ", resourceUrl = "  https://example.com/\0a  " }))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var body = await created.Content.ReadFromJsonAsync<JsonElement>(Ct);
            itemId = body.GetProperty("id").GetGuid();
            Assert.Equal("Mục 1", body.GetProperty("title").GetString());
        }

        using (var onlyNulTitle = await PostItemAsync(token, weekId, new { title = " \0 " }))
        {
            var body = await ProblemAssert.IsAsync(onlyNulTitle, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
        }

        using (var nulDescPost = await PostItemAsync(token, weekId, new { title = "OK", descriptionMd = "dòng 1\0dòng 2" }))
        {
            var body = await ProblemAssert.IsAsync(nulDescPost, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("descriptionMd", out _));
        }

        using (var patched = await PatchItemAsync(token, itemId, new { title = "  Mục\0 2  ", resourceUrl = "  https://example.com/\0b  ", version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, patched.StatusCode);
        }

        using (var nulDescPatch = await PatchItemAsync(token, itemId, new { descriptionMd = "a\0b", version = 1 }))
        {
            var body = await ProblemAssert.IsAsync(nulDescPatch, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("descriptionMd", out _));
        }

        await using var db = database.CreateContext();
        var stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, Ct);
        Assert.Equal("Mục 2", stored.Title);
        Assert.Equal("https://example.com/b", stored.ResourceUrl);
        Assert.Null(stored.DescriptionMd);
    }

    [Fact]
    public async Task Tuan_hoac_muc_bi_xoa_giua_luc_doc_va_luc_khoa_tra_404_khong_ghi_gi()
    {
        // Đổi không kiểm lại dữ liệu còn sống sau khi khóa thì thêm/sửa được vào bản ghi đã xóa và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // 1. POST /api/weeks/{id}/items: tuần bị xóa giữa lúc đọc roadmap_id và lúc khóa.
        var r1 = await SeedRoadmapAsync(user.Id, "R1", BaseTime);
        var w1 = await SeedWeekAsync(user.Id, r1, position: 1, name: "W1");
        var int1 = new RunAfterUnlockedReadInterceptor("roadmap_id", async () =>
        {
            await using var conn = new NpgsqlConnection(database.ApiConnectionString);
            await conn.OpenAsync(Ct);
            await using var cmd = new NpgsqlCommand("UPDATE weeks SET deleted_at = now() WHERE id = @id", conn);
            cmd.Parameters.AddWithValue("id", w1);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Ct));
        });
        await using (var api = CreateCustomHost(int1))
        using (var client = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.PostAsJsonAsync($"/api/weeks/{w1}/items", new { title = "Sai" }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            Assert.True(int1.Triggered);
        }

        // 2. PATCH /api/items/{id}: mục, tuần, hoặc lộ trình bị xóa giữa lúc đọc roadmap_id và lúc khóa.
        var cases = new[] { "item", "week", "roadmap" };
        foreach (var target in cases)
        {
            var r = await SeedRoadmapAsync(user.Id, $"R-{target}", BaseTime);
            var w = await SeedWeekAsync(user.Id, r, position: 1, name: $"W-{target}");
            var i = await SeedItemAsync(user.Id, r, w, position: 1, $"M-{target}", ItemStatus.Todo);

            var sql = target switch
            {
                "item" => "UPDATE items SET deleted_at = now() WHERE id = @id",
                "week" => "UPDATE weeks SET deleted_at = now() WHERE id = @id",
                _ => "UPDATE roadmaps SET deleted_at = now() WHERE id = @id",
            };
            var idToDelete = target switch
            {
                "item" => i,
                "week" => w,
                _ => r,
            };

            var interceptor = new RunAfterUnlockedReadInterceptor("roadmap_id", async () =>
            {
                await using var conn = new NpgsqlConnection(database.ApiConnectionString);
                await conn.OpenAsync(Ct);
                await using var cmd = new NpgsqlCommand(sql, conn);
                cmd.Parameters.AddWithValue("id", idToDelete);
                Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Ct));
            });

            await using var api = CreateCustomHost(interceptor);
            using var client = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            host.Clock.SetUtcNow(BaseTime.AddMinutes(5));
            using var res = await client.PatchAsJsonAsync($"/api/items/{i}", new { title = "Sau xóa", version = 0 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            Assert.True(interceptor.Triggered, $"Interceptor phải chạy cho nhánh xóa {target}.");

            await using var db = database.CreateContext();
            Assert.Equal($"M-{target}", (await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == i, Ct)).Title);
            Assert.Equal(BaseTime, (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == r, Ct)).UpdatedAt);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.Items.IgnoreQueryFilters().AsNoTracking().CountAsync(x => x.WeekId == w1, Ct));
            Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
        }
    }

    [Fact]
    public async Task Ghi_nhat_ky_loi_huy_ca_them_va_sua_muc()
    {
        // Đổi tách ghi mục và ghi nhật ký ra hai transaction riêng thì dữ liệu bị lưu dở và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var r = await SeedRoadmapAsync(user.Id, "Rollback mục", BaseTime);
        var w = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần 1");
        var item = await SeedItemAsync(user.Id, r, w, position: 1, "Gốc", ItemStatus.Todo, rowVersion: 2);

        var interceptor = new FailActivityLogInsertInterceptor();
        await using var failingApi = CreateCustomHost(interceptor);

        using (var client = failingApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
            using var createRes = await client.PostAsJsonAsync($"/api/weeks/{w}/items", new { title = "Không được lưu" }, Ct);
            await ProblemAssert.IsAsync(createRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn ghi activity_logs khi thêm mục.");

            interceptor.Reset();
            host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
            using var updateRes = await client.PatchAsJsonAsync($"/api/items/{item}", new { title = "Không được đổi", status = "done", version = 2 }, Ct);
            await ProblemAssert.IsAsync(updateRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn ghi activity_logs khi sửa mục.");
        }

        await using var db = database.CreateContext();
        var items = await db.Items.AsNoTracking().Where(x => x.WeekId == w).ToListAsync(Ct);
        Assert.Single(items);
        Assert.Equal("Gốc", items[0].Title);
        Assert.Equal(ItemStatus.Todo, items[0].Status);
        Assert.Null(items[0].CompletedAt);
        Assert.Equal(2, items[0].RowVersion);
        Assert.Equal(BaseTime, (await db.Roadmaps.AsNoTracking().SingleAsync(x => x.Id == r, Ct)).UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Thieu_Bearer_o_API_muc_tra_401_va_body_hong_tra_400()
    {
        // Đổi bỏ RequireAuthorization hoặc để body sai kiểu trả 500 thì đỏ.
        var id = Guid.CreateVersion7();
        using (var unauth = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            using var post = await unauth.PostAsJsonAsync($"/api/weeks/{id}/items", new { title = "T" }, Ct);
            await ProblemAssert.IsAsync(post, HttpStatusCode.Unauthorized, "unauthenticated");

            using var patch = await unauth.PatchAsJsonAsync($"/api/items/{id}", new { title = "T", version = 0 }, Ct);
            await ProblemAssert.IsAsync(patch, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        foreach (var bad in new[] { "null", "{", "", "{\"title\":123}", "{\"descriptionMd\":123,\"title\":\"OK\"}" })
        {
            using var res = await PostItemJsonAsync(token, id, bad);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        foreach (var bad in new[] { "null", "{", "", "{\"version\":\"a\"}", "{\"descriptionMd\":123,\"version\":0}", "{\"status\":123,\"version\":0}" })
        {
            using var res = await PatchItemJsonAsync(token, id, bad);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    private static void AssertSameProblemExceptTraceId(JsonElement expected, JsonElement actual)
    {
        Assert.Equal(expected.GetProperty("status").GetInt32(), actual.GetProperty("status").GetInt32());
        Assert.Equal(expected.GetProperty("code").GetString(), actual.GetProperty("code").GetString());
        Assert.Equal(expected.GetProperty("title").GetString(), actual.GetProperty("title").GetString());
        Assert.Equal(expected.GetProperty("detail").GetString(), actual.GetProperty("detail").GetString());
    }

    private static async Task<bool> WaitForLockOnTableAsync(
        string connectionString, string table1, string? table2, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            var sql = table2 is null
                ? "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE @t1)"
                : "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND (query ILIKE @t1 OR query ILIKE @t2))";
            await using var cmd = new NpgsqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("t1", $"%{table1}%");
            if (table2 is not null)
            {
                cmd.Parameters.AddWithValue("t2", $"%{table2}%");
            }

            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    // Lọc theo pg_blocking_pids để chỉ bắt đúng request đang chờ khóa của kết nối thử, tránh nhiễu khi chạy song song.
    private static async Task<bool> WaitForBlockedByPidAsync(
        string connectionString, int blockerPid, string table, Task requestTask, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            await using var cmd = new NpgsqlCommand(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM pg_stat_activity
                    WHERE datname = current_database()
                      AND wait_event_type = 'Lock'
                      AND @blockerPid = ANY(pg_blocking_pids(pid))
                      AND query ILIKE @table)
                """,
                conn);
            cmd.Parameters.AddWithValue("blockerPid", blockerPid);
            cmd.Parameters.AddWithValue("table", $"%{table}%");
            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            if (requestTask.IsCompleted)
            {
                return false;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    private async Task AssertProgressMatchesDetailAsync(
        string token, Guid roadmapId, Guid weekId, int expectedWeekPercent, int expectedRoadmapPercent)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await client.GetAsync($"/api/roadmaps/{roadmapId}", Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(expectedRoadmapPercent, body.GetProperty("percent").GetInt32());
        var week = body.GetProperty("weeks").EnumerateArray().Single(w => w.GetProperty("id").GetGuid() == weekId);
        Assert.Equal(expectedWeekPercent, week.GetProperty("percent").GetInt32());
    }

    private async Task AssertFirstRoadmapAsync(string token, Guid expectedFirstId, DateTimeOffset expectedUpdatedAt)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await client.GetAsync("/api/roadmaps", Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var items = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
        Assert.Equal(expectedFirstId, items[0].GetProperty("id").GetGuid());
        Assert.Equal(expectedUpdatedAt, items[0].GetProperty("updatedAt").GetDateTimeOffset());
    }

    private async Task BumpRoadmapAsync(string token, Guid roadmapId, DateTimeOffset at)
    {
        host.Clock.SetUtcNow(at);
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await client.PatchAsJsonAsync($"/api/roadmaps/{roadmapId}", new { title = $"L2 {at.ToUnixTimeSeconds()}" }, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "ItemTest/1.0", IPAddress.Parse(TestIpGenerator.NextIpv4()), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostWeekAsync(string token, Guid roadmapId, object payload)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsJsonAsync($"/api/roadmaps/{roadmapId}/weeks", payload, Ct);
    }

    private async Task<HttpResponseMessage> PatchWeekAsync(string token, Guid weekId, object payload)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsJsonAsync($"/api/weeks/{weekId}", payload, Ct);
    }

    private async Task<HttpResponseMessage> PostItemAsync(string token, Guid weekId, object payload, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync($"/api/weeks/{weekId}/items", payload, Ct);
    }

    private async Task<HttpResponseMessage> PostItemJsonAsync(string token, Guid weekId, string rawJson)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsync($"/api/weeks/{weekId}/items", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
    }

    private async Task<HttpResponseMessage> PatchItemAsync(string token, Guid itemId, object payload, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PatchAsJsonAsync($"/api/items/{itemId}", payload, Ct);
    }

    private async Task<HttpResponseMessage> PatchItemJsonAsync(string token, Guid itemId, string rawJson)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsync($"/api/items/{itemId}", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
    }

    private async Task<Guid> SeedRoadmapAsync(Guid userId, string title, DateTimeOffset time, int structureVersion = 0)
    {
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = title,
            StructureVersion = structureVersion,
            CreatedAt = time,
            UpdatedAt = time,
        };
        await using var db = database.CreateContext();
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);
        return roadmap.Id;
    }

    private async Task<Guid> SeedWeekAsync(
        Guid userId, Guid roadmapId, int position, string? name, DateTimeOffset? deletedAt = null)
    {
        var week = new Week
        {
            UserId = userId,
            RoadmapId = roadmapId,
            Position = position,
            Name = name,
            DeletedAt = deletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        await using var db = database.CreateContext();
        db.Weeks.Add(week);
        await db.SaveChangesAsync(Ct);
        return week.Id;
    }

    private async Task<Guid> SeedItemAsync(
        Guid userId,
        Guid roadmapId,
        Guid weekId,
        int position,
        string title,
        ItemStatus status,
        string? descriptionMd = null,
        string? resourceUrl = null,
        int rowVersion = 0,
        DateTimeOffset? deletedAt = null)
    {
        var item = new Item
        {
            UserId = userId,
            RoadmapId = roadmapId,
            WeekId = weekId,
            Position = position,
            Title = title,
            DescriptionMd = descriptionMd,
            ResourceUrl = resourceUrl,
            Status = status,
            CompletedAt = status == ItemStatus.Done ? BaseTime : null,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        await using var db = database.CreateContext();
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        return item.Id;
    }

    private WebApplicationFactory<Program> CreateCustomHost(IInterceptor interceptor) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", host.SigningKeyPem);
            builder.UseSetting("Auth:CodeHmacKey", host.HmacKey);
            builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", database.ApiConnectionString);
            builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
            builder.UseSetting("EMAIL_PROVIDER", "smtp");
            builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
            builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
            builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
            builder.UseSetting("SMTP_HOST", "127.0.0.1");
            builder.UseSetting("SMTP_PORT", "1");
            builder.UseSetting("SMTP_SECURITY", "none");
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(host.Clock);
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
            });
        });

    public sealed class ItemHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public LogCollector Logs { get; } = new();

        public string SigningKeyPem { get; } = ApiFactory.GenerateTestSigningKeyPem();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public DatabaseFixture Db { get; } = database;

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public ValueTask InitializeAsync()
        {
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", SigningKeyPem);
                builder.UseSetting("Auth:CodeHmacKey", HmacKey);
                builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", Db.ApiConnectionString);
                builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
                builder.UseSetting("EMAIL_PROVIDER", "smtp");
                builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
                builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
                builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
                builder.UseSetting("SMTP_HOST", "127.0.0.1");
                builder.UseSetting("SMTP_PORT", "1");
                builder.UseSetting("SMTP_SECURITY", "none");
                builder.ConfigureLogging(logging => logging.AddProvider(Logs));
                builder.ConfigureTestServices(services =>
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(Clock);
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                });
            });

            Api.CreateClient().Dispose();
            return ValueTask.CompletedTask;
        }

        public async ValueTask DisposeAsync() => await Api.DisposeAsync();
    }

    private sealed class PauseFirstInsertInterceptor(string table) : DbCommandInterceptor
    {
        private int _paused;
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Release() => _release.TrySetResult();

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            await MaybePauseAsync(command);
            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            await MaybePauseAsync(command);
            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private async Task MaybePauseAsync(DbCommand command)
        {
            if (command.CommandText.Contains($"INSERT INTO {table}", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _paused, 1, 0) == 0)
            {
                Entered.TrySetResult();
                await _release.Task;
            }
        }
    }

    private sealed class RunAfterUnlockedReadInterceptor(string marker, Func<Task> action) : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (!Triggered
                && command.CommandText.Contains(marker, StringComparison.OrdinalIgnoreCase)
                && !command.CommandText.Contains("FOR UPDATE", StringComparison.OrdinalIgnoreCase)
                && !command.CommandText.Contains("FOR NO KEY UPDATE", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                await action();
            }

            return await base.ReaderExecutedAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class FailActivityLogInsertInterceptor : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public void Reset() => Triggered = false;

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            ThrowIfActivityLog(command);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            ThrowIfActivityLog(command);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private void ThrowIfActivityLog(DbCommand command)
        {
            if (command.CommandText.Contains("activity_logs", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                throw new InvalidOperationException("Lỗi giả lập khi ghi activity_logs");
            }
        }
    }
}
