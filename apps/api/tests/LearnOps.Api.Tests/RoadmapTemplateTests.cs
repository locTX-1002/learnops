using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Common;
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
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// FR-16, BR-14, BR-20, BR-21, BR-30, BR-48, NFR-02, TC-154, TC-155, TC-156, TC-157, TC-159.
public sealed class RoadmapTemplateTests : IClassFixture<RoadmapTemplateTests.TemplateHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private static readonly string[] ExpectedTemplateIds = ["fullstack-dotnet", "devops", "ai-engineer", "english", "chinese", "japanese"];
    private static readonly int[] ExpectedWeekCounts = [10, 10, 9, 6, 8, 6];
    private static readonly int[] ExpectedItemCounts = [29, 28, 25, 14, 17, 14];
    private static readonly string[] ExpectedViTitles = ["Fullstack .NET", "DevOps", "AI Engineer", "Tiếng Anh", "Tiếng Trung", "Tiếng Nhật"];
    private static readonly string[] ExpectedEnTitles = ["Fullstack .NET", "DevOps", "AI Engineer", "English", "Chinese", "Japanese"];

    private readonly DatabaseFixture database;
    private readonly TemplateHost host;

    public RoadmapTemplateTests(TemplateHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC154_Danh_sach_mau_tra_du_3_mau_dung_ngon_ngu_thu_tu_va_chua_dang_nhap_tra_401()
    {
        // Đổi luôn trả bản vi cho người dùng en, đọc Accept-Language thay vì ui_language DB hoặc bỏ RequireAuthorization thì đỏ.
        using (var anonClient = host.Api.CreateBffClient(clientIp: "10.12.0.1"))
        {
            using var anonList = await anonClient.GetAsync("/api/roadmap-templates", Ct);
            await ProblemAssert.IsAsync(anonList, HttpStatusCode.Unauthorized, "unauthenticated");

            using var anonUse = await anonClient.PostAsJsonAsync("/api/roadmaps/from-template", new { templateId = "devops" }, Ct);
            await ProblemAssert.IsAsync(anonUse, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        await SetUserLanguageAsync(userB.Id, UiLanguage.En);

        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenB = await CreateAccessTokenAsync(userB.Id);

        var expectedVi = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(UiLanguage.Vi));
        var expectedEn = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(UiLanguage.En));

        JsonElement viItems;
        // Gửi Accept-Language ngược để chứng minh nội dung mẫu theo uiLanguage trong DB, không theo header.
        using (var resA = await GetTemplatesAsync(tokenA, acceptLanguage: "en"))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            viItems = (await resA.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
        }

        Assert.Equal(6, viItems.GetArrayLength());
        AssertTemplatesMatchJson(viItems, expectedVi);
        Assert.Equal("Từ thiết kế, API .NET, giao diện Next.js tới đưa app lên mạng.", viItems[0].GetProperty("description").GetString());
        Assert.Equal("Linux và mạng cơ bản", viItems[1].GetProperty("weeks")[0].GetProperty("name").GetString());
        Assert.Equal("Viết Dockerfile cho một API", viItems[1].GetProperty("weeks")[1].GetProperty("items")[0].GetProperty("title").GetString());
        Assert.Equal("https://docs.docker.com/get-started/", viItems[1].GetProperty("weeks")[1].GetProperty("items")[0].GetProperty("resourceUrl").GetString());
        Assert.Equal(JsonValueKind.Null, viItems[1].GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("resourceUrl").ValueKind);

        JsonElement enItems;
        using (var resB = await GetTemplatesAsync(tokenB, acceptLanguage: "vi"))
        {
            Assert.Equal(HttpStatusCode.OK, resB.StatusCode);
            enItems = (await resB.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
        }

        Assert.Equal(6, enItems.GetArrayLength());
        AssertTemplatesMatchJson(enItems, expectedEn);
        Assert.NotEqual(
            viItems[1].GetProperty("description").GetString(),
            enItems[1].GetProperty("description").GetString());
        Assert.NotEqual(
            viItems[1].GetProperty("weeks")[0].GetProperty("name").GetString(),
            enItems[1].GetProperty("weeks")[0].GetProperty("name").GetString());
        Assert.NotEqual(
            viItems[1].GetProperty("weeks")[1].GetProperty("items")[0].GetProperty("title").GetString(),
            enItems[1].GetProperty("weeks")[1].GetProperty("items")[0].GetProperty("title").GetString());
    }

    [Fact]
    public async Task TC155_Dung_mau_tao_lo_trinh_rieng_du_tuan_muc_thu_tu_va_nguoi_khac_tra_404()
    {
        // Đổi đảo thứ tự tuần/mục, bỏ chép resourceUrl, trả bản vi cho user en hoặc bỏ lọc user_id thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        await SetUserLanguageAsync(userB.Id, UiLanguage.En);

        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenB = await CreateAccessTokenAsync(userB.Id);
        var expectedViDevops = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(UiLanguage.Vi))[1];
        var expectedEnDevops = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(UiLanguage.En))[1];

        Guid firstId;
        using (var res1 = await PostFromTemplateAsync(tokenA, "devops"))
        {
            Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
            var body = await res1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            firstId = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/roadmaps/{firstId}", res1.Headers.Location?.OriginalString);
            Assert.Equal("DevOps", body.GetProperty("title").GetString());
            Assert.Equal(0, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        // Dùng lại mẫu đang học thì trả đúng lộ trình đó, không tạo thêm (BR-56).
        using (var res2 = await PostFromTemplateAsync(tokenA, "devops"))
        {
            Assert.Equal(HttpStatusCode.OK, res2.StatusCode);
            var body = await res2.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(firstId, body.GetProperty("id").GetGuid());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        }

        using (var detailRes = await GetRoadmapAsync(tokenA, firstId))
        {
            Assert.Equal(HttpStatusCode.OK, detailRes.StatusCode);
            var detail = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("DevOps", detail.GetProperty("title").GetString());
            Assert.Equal(0, detail.GetProperty("structureVersion").GetInt32());
            Assert.Equal(0, detail.GetProperty("percent").GetInt32());
            Assert.Equal(0, detail.GetProperty("doneCount").GetInt32());
            Assert.Equal(28, detail.GetProperty("totalCount").GetInt32());

            var weeks = detail.GetProperty("weeks");
            Assert.Equal(10, weeks.GetArrayLength());
            for (var w = 0; w < 10; w++)
            {
                var expWeek = expectedViDevops.GetProperty("weeks")[w];
                Assert.Equal(w + 1, weeks[w].GetProperty("position").GetInt32());
                Assert.Equal(expWeek.GetProperty("name").GetString(), weeks[w].GetProperty("name").GetString());
                Assert.Equal(0, weeks[w].GetProperty("version").GetInt32());
                Assert.Equal(0, weeks[w].GetProperty("percent").GetInt32());

                var items = weeks[w].GetProperty("items");
                var expItems = expWeek.GetProperty("items");
                Assert.Equal(expItems.GetArrayLength(), items.GetArrayLength());
                for (var i = 0; i < expItems.GetArrayLength(); i++)
                {
                    Assert.Equal(i + 1, items[i].GetProperty("position").GetInt32());
                    Assert.Equal(expItems[i].GetProperty("title").GetString(), items[i].GetProperty("title").GetString());
                    Assert.Equal("todo", items[i].GetProperty("status").GetString());
                    Assert.Equal(0, items[i].GetProperty("version").GetInt32());
                }
            }
        }

        await using (var db = database.CreateContext())
        {
            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == firstId, Ct);
            Assert.Equal(userA.Id, roadmap.UserId);
            Assert.Equal(BaseTime, roadmap.CreatedAt);
            Assert.Equal(BaseTime, roadmap.UpdatedAt);

            var dbWeeks = await db.Weeks.AsNoTracking()
                .Where(w => w.RoadmapId == firstId)
                .OrderBy(w => w.Position)
                .ToListAsync(Ct);
            Assert.Equal(10, dbWeeks.Count);
            Assert.All(dbWeeks, w => Assert.Equal(userA.Id, w.UserId));

            var dbItems = await db.Items.AsNoTracking()
                .Where(i => i.RoadmapId == firstId)
                .ToListAsync(Ct);
            Assert.Equal(28, dbItems.Count);
            var byWeek = dbItems.ToLookup(i => i.WeekId);
            for (var w = 0; w < dbWeeks.Count; w++)
            {
                var expItems = expectedViDevops.GetProperty("weeks")[w].GetProperty("items");
                var actualItems = byWeek[dbWeeks[w].Id].OrderBy(i => i.Position).ToList();
                Assert.Equal(expItems.GetArrayLength(), actualItems.Count);
                for (var i = 0; i < actualItems.Count; i++)
                {
                    var expectedUrl = expItems[i].GetProperty("resourceUrl").GetString();
                    Assert.Equal(userA.Id, actualItems[i].UserId);
                    Assert.Equal(i + 1, actualItems[i].Position);
                    Assert.Equal(expItems[i].GetProperty("title").GetString(), actualItems[i].Title);
                    Assert.Equal(expectedUrl, actualItems[i].ResourceUrl);
                    Assert.Equal(DescriptionOf(expItems[i]), actualItems[i].DescriptionMd);
                    Assert.Equal(ItemStatus.Todo, actualItems[i].Status);
                    Assert.Null(actualItems[i].CompletedAt);
                    Assert.Equal(0, actualItems[i].RowVersion);
                }
            }

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.RoadmapId == firstId, Ct);
            Assert.Equal(userA.Id, log.UserId);
            Assert.Equal(ActivityEntityType.Roadmap, log.EntityType);
            Assert.Equal(firstId, log.EntityId);
            Assert.Equal(ActivityAction.Created, log.Action);
            Assert.Null(log.Before);
            Assert.Equal(BaseTime, log.OccurredAt);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal("DevOps", afterDoc.RootElement.GetProperty("title").GetString());
            Assert.Equal("devops", afterDoc.RootElement.GetProperty("templateId").GetString());
            Assert.Equal(10, afterDoc.RootElement.GetProperty("weekCount").GetInt32());
            Assert.Equal(28, afterDoc.RootElement.GetProperty("itemCount").GetInt32());
        }

        // B không được mở lộ trình của A (NFR-02).
        using (var forbidden = await GetRoadmapAsync(tokenB, firstId))
        {
            await ProblemAssert.IsAsync(forbidden, HttpStatusCode.NotFound, "not_found");
        }

        // B dùng giao diện tiếng Anh tạo lộ trình từ mẫu DevOps -> nội dung tiếng Anh.
        Guid bId;
        using (var bRes = await PostFromTemplateAsync(tokenB, "devops"))
        {
            Assert.Equal(HttpStatusCode.Created, bRes.StatusCode);
            bId = (await bRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var bDetail = await GetRoadmapAsync(tokenB, bId))
        {
            Assert.Equal(HttpStatusCode.OK, bDetail.StatusCode);
            var body = await bDetail.Content.ReadFromJsonAsync<JsonElement>(Ct);
            var weeks = body.GetProperty("weeks");
            Assert.Equal(expectedEnDevops.GetProperty("weeks")[0].GetProperty("name").GetString(), weeks[0].GetProperty("name").GetString());
            Assert.Equal(expectedEnDevops.GetProperty("weeks")[1].GetProperty("items")[0].GetProperty("title").GetString(),
                weeks[1].GetProperty("items")[0].GetProperty("title").GetString());
        }

        // Kiểm các mẫu còn lại cũng tạo đủ số tuần và số mục.
        foreach (var (templateId, weekCount, itemCount) in new[]
        {
            ("fullstack-dotnet", 10, 29),
            ("ai-engineer", 9, 25),
            ("english", 6, 14),
            ("chinese", 8, 17),
            ("japanese", 6, 14),
        })
        {
            using var res = await PostFromTemplateAsync(tokenA, templateId);
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var id = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();

            using var detailRes = await GetRoadmapAsync(tokenA, id);
            var detail = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(weekCount, detail.GetProperty("weeks").GetArrayLength());
            Assert.Equal(itemCount, detail.GetProperty("totalCount").GetInt32());
        }

        // Mô tả của mẫu phải vào đúng từng mục, theo ngôn ngữ của người tạo.
        foreach (var (token, userId, language, expectedStatus) in new[]
        {
            (tokenA, userA.Id, UiLanguage.Vi, HttpStatusCode.OK),
            (tokenB, userB.Id, UiLanguage.En, HttpStatusCode.Created),
        })
        {
            var fullstackId = await CreateFromTemplateAndGetIdAsync(token, "fullstack-dotnet", expectedStatus);
            var expected = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(language))[0]
                .GetProperty("weeks").EnumerateArray()
                .SelectMany(w => w.GetProperty("items").EnumerateArray())
                .Select(DescriptionOf)
                .ToList();
            Assert.DoesNotContain(null, expected);

            await using var db = database.CreateContext();
            var actual = await db.Items.AsNoTracking()
                .Where(i => i.RoadmapId == fullstackId && i.UserId == userId)
                .Join(db.Weeks, i => i.WeekId, w => w.Id, (i, w) => new { Week = w.Position, i.Position, i.DescriptionMd })
                .OrderBy(x => x.Week).ThenBy(x => x.Position)
                .Select(x => x.DescriptionMd)
                .ToListAsync(Ct);
            Assert.Equal(expected, actual);
        }
    }

    [Fact]
    public async Task TC156_Sua_lo_trinh_tu_mau_va_doi_ngon_ngu_khong_anh_huong_mau_hay_nguoi_khac()
    {
        // Đổi dùng chung tham chiếu hoặc dịch lại nội dung lộ trình theo ngôn ngữ tài khoản thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenB = await CreateAccessTokenAsync(userB.Id);

        var a1Id = await CreateFromTemplateAndGetIdAsync(tokenA, "devops");
        Guid a2Id;
        using (var client = host.Api.CreateBffClient(clientIp: "10.12.8.7"))
        {
            // Một khóa chỉ có một lộ trình đang học nên bản thứ hai có từ "Bắt đầu lại" (BR-56).
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            using var restarted = await client.PostAsync($"/api/roadmaps/{a1Id}/restart", null, Ct);
            Assert.Equal(HttpStatusCode.Created, restarted.StatusCode);
            a2Id = (await restarted.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        var bId = await CreateFromTemplateAndGetIdAsync(tokenB, "devops");
        Assert.NotEqual(a1Id, a2Id);

        Guid a1Week1Id;
        Guid a1Week2Id;
        Guid a1Item1Id;
        using (var detailRes = await GetRoadmapAsync(tokenA, a1Id))
        {
            var weeks = (await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("weeks");
            a1Week1Id = weeks[0].GetProperty("id").GetGuid();
            a1Week2Id = weeks[1].GetProperty("id").GetGuid();
            a1Item1Id = weeks[0].GetProperty("items")[0].GetProperty("id").GetGuid();
        }

        // Đổi tên tuần 1 qua API.
        using (var renameRes = await PatchWeekAsync(tokenA, a1Week1Id, "Tuần 1 đã sửa", version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, renameRes.StatusCode);
        }

        // Xóa mềm tuần 2 trong DB vì nhánh này chưa có API DELETE /api/weeks/{id}.
        await using (var db = database.CreateContext())
        {
            await db.Weeks
                .Where(w => w.Id == a1Week2Id && w.UserId == userA.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.DeletedAt, BaseTime.AddMinutes(5)), Ct);
        }

        // Tích xong mục 1 của tuần 1 qua API.
        using (var itemRes = await PatchItemAsync(tokenA, a1Item1Id, "done", version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, itemRes.StatusCode);
        }

        // Kiểm lộ trình 1 của A: 9 tuần, 25 mục (28 - 3 mục của tuần 2 đã xóa), 1/25 = 4% (BR-21).
        using (var a1After = await GetRoadmapAsync(tokenA, a1Id))
        {
            var body = await a1After.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(9, body.GetProperty("weeks").GetArrayLength());
            Assert.Equal("Tuần 1 đã sửa", body.GetProperty("weeks")[0].GetProperty("name").GetString());
            Assert.Equal(1, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(25, body.GetProperty("totalCount").GetInt32());
            Assert.Equal(4, body.GetProperty("percent").GetInt32());
        }

        // Lộ trình 2 của A và lộ trình của B không đổi.
        foreach (var (token, id) in new[] { (tokenA, a2Id), (tokenB, bId) })
        {
            using var otherRes = await GetRoadmapAsync(token, id);
            var body = await otherRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(10, body.GetProperty("weeks").GetArrayLength());
            Assert.Equal("Linux và mạng cơ bản", body.GetProperty("weeks")[0].GetProperty("name").GetString());
            Assert.Equal(0, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(28, body.GetProperty("totalCount").GetInt32());
            Assert.Equal(0, body.GetProperty("percent").GetInt32());
        }

        // Danh sách mẫu không đổi.
        using (var tplBefore = await GetTemplatesAsync(tokenA))
        {
            var devops = (await tplBefore.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items")[1];
            Assert.Equal(10, devops.GetProperty("weekCount").GetInt32());
            Assert.Equal(28, devops.GetProperty("itemCount").GetInt32());
            Assert.Equal("Linux và mạng cơ bản", devops.GetProperty("weeks")[0].GetProperty("name").GetString());
        }

        // A đổi sang tiếng Anh: danh sách mẫu sang tiếng Anh nhưng lộ trình đã tạo giữ tiếng Việt (BR-14).
        using (var prefRes = await PatchLanguageAsync(tokenA, "en"))
        {
            Assert.Equal(HttpStatusCode.NoContent, prefRes.StatusCode);
        }

        var expectedEn = ParseTemplateList(RoadmapTemplateCatalog.ReadEmbeddedJson(UiLanguage.En));
        using (var tplAfter = await GetTemplatesAsync(tokenA))
        {
            var items = (await tplAfter.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal(expectedEn[1].GetProperty("weeks")[0].GetProperty("name").GetString(),
                items[1].GetProperty("weeks")[0].GetProperty("name").GetString());
        }

        using (var a1StillVi = await GetRoadmapAsync(tokenA, a1Id))
        {
            var body = await a1StillVi.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Tuần 1 đã sửa", body.GetProperty("weeks")[0].GetProperty("name").GetString());
            Assert.Equal("Dùng dòng lệnh, quyền file, tiến trình",
                body.GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("title").GetString());
        }
    }

    [Fact]
    public async Task TC157_Mau_khong_ton_tai_tra_404_va_loi_khi_ghi_muc_rollback_toan_bo()
    {
        // Đổi bỏ transaction khi tạo từ mẫu, sai mã lỗi 404/400 hoặc bỏ lọc NUL/khoảng trắng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        using (var notFoundVi = await PostFromTemplateAsync(token, "khong-co", acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(notFoundVi, HttpStatusCode.NotFound, "not_found");
            Assert.Equal("Không tìm thấy", body.GetProperty("title").GetString());
        }

        using (var notFoundUpper = await PostFromTemplateAsync(token, "DEVOPS", acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(notFoundUpper, HttpStatusCode.NotFound, "not_found");
            Assert.Equal("Not found", body.GetProperty("title").GetString());
        }

        foreach (var bad in new string?[] { null, "", "   ", "\0", "  \0  " })
        {
            using var resVi = await PostFromTemplateAsync(token, bad, acceptLanguage: "vi");
            var bodyVi = await ProblemAssert.IsAsync(resVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Chưa chọn mẫu.", bodyVi.GetProperty("errors").GetProperty("templateId").EnumerateArray().Select(x => x.GetString()));

            using var resEn = await PostFromTemplateAsync(token, bad, acceptLanguage: "en");
            var bodyEn = await ProblemAssert.IsAsync(resEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Template is required.", bodyEn.GetProperty("errors").GetProperty("templateId").EnumerateArray().Select(x => x.GetString()));
        }

        foreach (var raw in new[] { "{\"templateId\":123}", "{\"templateId\":[]}", "{}", "null", "{", "" })
        {
            using var client = host.Api.CreateBffClient(clientIp: "10.12.2.1");
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.PostAsync("/api/roadmaps/from-template", new StringContent(raw, Encoding.UTF8, "application/json"), Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        // Lỗi giữa chừng khi đang ghi mục phải rollback toàn bộ roadmaps, weeks, items, activity_logs.
        var interceptor = new FailItemInsertInterceptor();
        await using (var failingApi = CreateCustomHost(interceptor))
        using (var client = failingApi.CreateBffClient(clientIp: "10.12.2.2"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.PostAsJsonAsync("/api/roadmaps/from-template", new { templateId = "devops" }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn lệnh INSERT INTO items.");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().CountAsync(r => r.UserId == user.Id, Ct));
            Assert.Equal(0, await db.Weeks.IgnoreQueryFilters().AsNoTracking().CountAsync(w => w.UserId == user.Id, Ct));
            Assert.Equal(0, await db.Items.IgnoreQueryFilters().AsNoTracking().CountAsync(i => i.UserId == user.Id, Ct));
            Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
        }

        // Khoảng trắng và NUL được làm sạch trước khi tìm mẫu.
        using (var normalizedRes = await PostFromTemplateAsync(token, "  devops\0  "))
        {
            Assert.Equal(HttpStatusCode.Created, normalizedRes.StatusCode);
            var body = await normalizedRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("DevOps", body.GetProperty("title").GetString());
        }
    }

    [Fact]
    public void TC159_Kiem_moi_file_mau_nhung_hop_le_va_tu_choi_ban_sai_luc_khoi_dong()
    {
        // Đổi bỏ kiểm tra file mẫu lúc khởi động, bỏ kiểm link https hoặc bỏ so khớp vi/en thì đỏ.
        using var provider = BuildTemplateProvider(jsonLoader: null);
        provider.GetRequiredService<IStartupValidator>().Validate();

        var catalog = provider.GetRequiredService<RoadmapTemplateCatalog>();
        var vi = catalog.GetAll(UiLanguage.Vi);
        var en = catalog.GetAll(UiLanguage.En);

        Assert.Equal(ExpectedTemplateIds, vi.Select(t => t.Id).ToArray());
        Assert.Equal(ExpectedTemplateIds, en.Select(t => t.Id).ToArray());
        Assert.Equal(ExpectedViTitles, vi.Select(t => t.Title).ToArray());
        Assert.Equal(ExpectedEnTitles, en.Select(t => t.Title).ToArray());
        Assert.Equal(ExpectedWeekCounts, vi.Select(t => t.WeekCount).ToArray());
        Assert.Equal(ExpectedItemCounts, vi.Select(t => t.ItemCount).ToArray());

        foreach (var list in new[] { vi, en })
        {
            Assert.Equal(list.Count, list.Select(t => t.Id).Distinct(StringComparer.Ordinal).Count());
            foreach (var template in list)
            {
                Assert.InRange(template.WeekCount, 1, RoadmapTemplateCatalog.MaxWeeksPerTemplate);
                Assert.InRange(template.ItemCount, 1, RoadmapTemplateCatalog.MaxItemsPerTemplate);
                Assert.InRange(template.Title.Length, 1, RoadmapPolicy.MaxTitleLength);
                Assert.Equal(template.Weeks.Count, template.WeekCount);
                Assert.Equal(template.Weeks.Sum(w => w.Items.Count), template.ItemCount);

                foreach (var week in template.Weeks)
                {
                    Assert.NotEmpty(week.Items);
                    Assert.InRange(week.Name.Length, 1, RoadmapPolicy.MaxWeekNameLength);
                    foreach (var item in week.Items)
                    {
                        Assert.InRange(item.Title.Length, 1, RoadmapPolicy.MaxTitleLength);
                        if (item.ResourceUrl is not null)
                        {
                            Assert.StartsWith("https://", item.ResourceUrl, StringComparison.OrdinalIgnoreCase);
                            Assert.True(RoadmapPolicy.IsValidResourceUrl(item.ResourceUrl), item.ResourceUrl);
                        }
                    }
                }
            }
        }

        // So khớp 1-1 giữa vi và en (id, số tuần, số mục mỗi tuần, link).
        var totalLinks = 0;
        for (var t = 0; t < vi.Count; t++)
        {
            Assert.Equal(vi[t].Id, en[t].Id);
            Assert.Equal(vi[t].Weeks.Count, en[t].Weeks.Count);
            for (var w = 0; w < vi[t].Weeks.Count; w++)
            {
                Assert.Equal(vi[t].Weeks[w].Items.Count, en[t].Weeks[w].Items.Count);
                for (var i = 0; i < vi[t].Weeks[w].Items.Count; i++)
                {
                    var viUrl = vi[t].Weeks[w].Items[i].ResourceUrl;
                    var enUrl = en[t].Weeks[w].Items[i].ResourceUrl;
                    Assert.Equal(viUrl, enUrl);
                    if (viUrl is not null)
                    {
                        totalLinks++;
                    }
                }
            }
        }

        // Fullstack .NET 29 link, DevOps 17, AI Engineer 8, ba khóa ngoại ngữ 45. Mục nào cũng có mô tả.
        Assert.Equal(99, totalLinks);
        Assert.All(new[] { vi[0], en[0] }.SelectMany(t => t.Weeks).SelectMany(w => w.Items), item => Assert.NotNull(item.ResourceUrl));
        Assert.All(vi.Concat(en).SelectMany(t => t.Weeks).SelectMany(w => w.Items), item =>
        {
            Assert.NotNull(item.DescriptionMd);
            Assert.InRange(item.DescriptionMd!.Length, 1, RoadmapPolicy.MaxItemDescriptionLength);
        });

        // Tuần nào cũng có bài tập, và bài nào cũng có tiêu chí trỏ về để người học biết quay lại đâu.
        Assert.All(vi.Concat(en).SelectMany(t => t.Weeks), week =>
        {
            Assert.NotNull(week.Homework);
            Assert.NotNull(week.Homework!.HintStartMd);
            Assert.NotNull(week.Homework.HintPitfallMd);
            Assert.Equal(
                Enumerable.Range(1, week.Items.Count),
                week.Homework.Criteria.Select(c => c.Item!.Value).Distinct().Order());
        });

        // Các bản hợp lệ sát biên độ dài phải qua.
        var url2000 = "https://example.com/" + new string('a', 2000 - "https://example.com/".Length);
        Assert.Equal(2000, url2000.Length);
        ValidateJsonPair(
            BuildSingleTemplateJson("bien-ok", new string('T', 200), "Mô tả", BuildWeeks(1, 1, new string('W', 100), new string('I', 200), url2000)),
            BuildSingleTemplateJson("bien-ok", new string('T', 200), "Description", BuildWeeks(1, 1, new string('W', 100), new string('I', 200), url2000)));

        ValidateJsonPair(
            BuildDescribed(new string('M', 9_970) + "[a](https://example.com/a)"),
            BuildDescribed("Text [b](https://example.com/a)"));

        // Mỗi ngôn ngữ được chọn video riêng.
        ValidateJsonPair(
            BuildDescribed("[v](https://www.youtube.com/watch?v=aaaaaaaaaaa) [a](https://example.com/a)"),
            BuildDescribed("[v](https://www.youtube.com/watch?v=bbbbbbbbbbb) [a](https://example.com/a)"));

        // Các bản sai cố ý phải chặn lúc khởi động.
        var invalidCases = new (string Name, string ViJson, string EnJson)[]
        {
            ("json-hong", "{", "{}"),
            ("danh-sach-rong", "{\"items\":[]}", "{\"items\":[]}"),
            ("trung-id",
                BuildTemplatesJson(BuildTemplateObject("dup", "A", "Desc", BuildWeeks(1, 1)), BuildTemplateObject("dup", "B", "Desc", BuildWeeks(1, 1))),
                BuildTemplatesJson(BuildTemplateObject("dup", "A", "Desc", BuildWeeks(1, 1)), BuildTemplateObject("dup", "B", "Desc", BuildWeeks(1, 1)))),
            ("khong-co-tuan",
                BuildSingleTemplateJson("no-week", "T", "D", []),
                BuildSingleTemplateJson("no-week", "T", "D", [])),
            ("tuan-rong",
                BuildSingleTemplateJson("empty-week", "T", "D", [new("W1", [])]),
                BuildSingleTemplateJson("empty-week", "T", "D", [new("W1", [])])),
            ("ten-lo-trinh-201",
                BuildSingleTemplateJson("t201", new string('T', 201), "D", BuildWeeks(1, 1)),
                BuildSingleTemplateJson("t201", new string('T', 201), "D", BuildWeeks(1, 1))),
            ("ten-tuan-101",
                BuildSingleTemplateJson("w101", "T", "D", BuildWeeks(1, 1, new string('W', 101))),
                BuildSingleTemplateJson("w101", "T", "D", BuildWeeks(1, 1, new string('W', 101)))),
            ("ten-muc-201",
                BuildSingleTemplateJson("i201", "T", "D", BuildWeeks(1, 1, "W1", new string('I', 201))),
                BuildSingleTemplateJson("i201", "T", "D", BuildWeeks(1, 1, "W1", new string('I', 201)))),
            ("link-http",
                BuildSingleTemplateJson("http", "T", "D", BuildWeeks(1, 1, url: "http://docs.docker.com/get-started/")),
                BuildSingleTemplateJson("http", "T", "D", BuildWeeks(1, 1, url: "http://docs.docker.com/get-started/"))),
            ("link-javascript",
                BuildSingleTemplateJson("js", "T", "D", BuildWeeks(1, 1, url: "javascript:alert(1)")),
                BuildSingleTemplateJson("js", "T", "D", BuildWeeks(1, 1, url: "javascript:alert(1)"))),
            ("link-data",
                BuildSingleTemplateJson("data", "T", "D", BuildWeeks(1, 1, url: "data:text/html,hi")),
                BuildSingleTemplateJson("data", "T", "D", BuildWeeks(1, 1, url: "data:text/html,hi"))),
            ("link-thieu-host",
                BuildSingleTemplateJson("no-host", "T", "D", BuildWeeks(1, 1, url: "https://")),
                BuildSingleTemplateJson("no-host", "T", "D", BuildWeeks(1, 1, url: "https://"))),
            ("link-rong",
                BuildSingleTemplateJson("empty-url", "T", "D", BuildWeeks(1, 1, url: "")),
                BuildSingleTemplateJson("empty-url", "T", "D", BuildWeeks(1, 1, url: ""))),
            ("link-2001",
                BuildSingleTemplateJson("u2001", "T", "D", BuildWeeks(1, 1, url: url2000 + "x")),
                BuildSingleTemplateJson("u2001", "T", "D", BuildWeeks(1, 1, url: url2000 + "x"))),
            ("mo-ta-rong", BuildDescribed(""), BuildDescribed("")),
            ("mo-ta-10001", BuildDescribed(new string('M', 10_001)), BuildDescribed(new string('M', 10_001))),
            ("mo-ta-link-http", BuildDescribed("[a](http://example.com)"), BuildDescribed("[a](http://example.com)")),
            ("mo-ta-link-javascript", BuildDescribed("[a](javascript:alert)"), BuildDescribed("[a](javascript:alert)")),
            ("mo-ta-thieu-ban-en", BuildDescribed("Mô tả"), BuildDescribed(null)),
            ("mo-ta-lech-link", BuildDescribed("[a](https://example.com/a)"), BuildDescribed("[a](https://example.com/b)")),
            ("mo-ta-thieu-video-en", BuildDescribed("[v](https://www.youtube.com/watch?v=aaaaaaaaaaa)"), BuildDescribed("Text")),
            ("nhom-la", BuildClassified("music", "beginner"), BuildClassified("music", "beginner")),
            ("thieu-nhom", BuildClassified(null, "beginner"), BuildClassified(null, "beginner")),
            ("trinh-do-la", BuildClassified("programming", "Beginner"), BuildClassified("programming", "Beginner")),
            ("lech-nhom-vi-en", BuildClassified("programming", "beginner"), BuildClassified("languages", "beginner")),
            ("lech-trinh-do-vi-en", BuildClassified("programming", "beginner"), BuildClassified("programming", "advanced")),
            ("lech-id-vi-en",
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 1)),
                BuildSingleTemplateJson("beta", "T", "D", BuildWeeks(1, 1))),
            ("lech-so-tuan-vi-en",
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(2, 1)),
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 1))),
            ("lech-so-muc-vi-en",
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 2)),
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 1))),
            ("lech-link-vi-en",
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 1, url: "https://example.com/a")),
                BuildSingleTemplateJson("alpha", "T", "D", BuildWeeks(1, 1, url: "https://example.com/b"))),
        };

        foreach (var (name, viJson, enJson) in invalidCases)
        {
            var ex = Assert.Throws<OptionsValidationException>(() => ValidateJsonPair(viJson, enJson));
            Assert.False(string.IsNullOrWhiteSpace(ex.Message), $"Thiếu thông báo lỗi cho ca '{name}'.");
        }
    }

    [Fact]
    public void TC159_Bien_so_tuan_toi_da_12_nhan_12_tu_choi_13()
    {
        // Đổi MaxWeeksPerTemplate (vd < 12 hoặc > 12) thì đỏ.
        var ok12 = BuildSingleTemplateJson("w12", "T", "D", BuildWeeks(12, 1));
        ValidateJsonPair(ok12, ok12);

        var bad13 = BuildSingleTemplateJson("w13", "T", "D", BuildWeeks(13, 1));
        Assert.Throws<OptionsValidationException>(() => ValidateJsonPair(bad13, bad13));
    }

    [Fact]
    public void TC159_Bien_so_muc_toi_da_60_nhan_60_tu_choi_61()
    {
        // Đổi MaxItemsPerTemplate (vd < 60 hoặc > 60) thì đỏ.
        var ok60 = BuildSingleTemplateJson("i60", "T", "D", BuildWeeks(12, 5));
        ValidateJsonPair(ok60, ok60);

        var weeks61 = BuildWeeks(11, 5)
            .Append(new TestWeek("W12", Enumerable.Range(1, 6).Select(i => new TestItem($"I{i}", null)).ToList()))
            .ToList();
        var bad61 = BuildSingleTemplateJson("i61", "T", "D", weeks61);
        Assert.Throws<OptionsValidationException>(() => ValidateJsonPair(bad61, bad61));
    }

    private static void ValidateJsonPair(string viJson, string enJson)
    {
        using var provider = BuildTemplateProvider(lang => lang == UiLanguage.Vi ? viJson : enJson);
        provider.GetRequiredService<IStartupValidator>().Validate();
    }

    private static ServiceProvider BuildTemplateProvider(Func<UiLanguage, string>? jsonLoader)
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        if (jsonLoader is not null)
        {
            services.PostConfigure<RoadmapTemplateOptions>(options => options.JsonLoader = jsonLoader);
        }

        return services.BuildServiceProvider();
    }

    private static JsonElement ParseTemplateList(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.GetProperty("items").Clone();
    }

    private static string? DescriptionOf(JsonElement item) =>
        item.TryGetProperty("descriptionMd", out var description) ? description.GetString() : null;

    private static void AssertTemplatesMatchJson(JsonElement actualItems, JsonElement expectedItems)
    {
        Assert.Equal(expectedItems.GetArrayLength(), actualItems.GetArrayLength());
        for (var t = 0; t < expectedItems.GetArrayLength(); t++)
        {
            var act = actualItems[t];
            var exp = expectedItems[t];
            Assert.Equal(exp.GetProperty("id").GetString(), act.GetProperty("id").GetString());
            Assert.Equal(exp.GetProperty("title").GetString(), act.GetProperty("title").GetString());
            Assert.Equal(exp.GetProperty("description").GetString(), act.GetProperty("description").GetString());
            Assert.Equal(exp.GetProperty("category").GetString(), act.GetProperty("category").GetString());
            Assert.Equal(exp.GetProperty("level").GetString(), act.GetProperty("level").GetString());

            var expWeeks = exp.GetProperty("weeks");
            var actWeeks = act.GetProperty("weeks");
            Assert.Equal(expWeeks.GetArrayLength(), actWeeks.GetArrayLength());
            Assert.Equal(expWeeks.GetArrayLength(), act.GetProperty("weekCount").GetInt32());

            var itemCount = 0;
            for (var w = 0; w < expWeeks.GetArrayLength(); w++)
            {
                Assert.Equal(expWeeks[w].GetProperty("name").GetString(), actWeeks[w].GetProperty("name").GetString());
                var expWeekItems = expWeeks[w].GetProperty("items");
                var actWeekItems = actWeeks[w].GetProperty("items");
                Assert.Equal(expWeekItems.GetArrayLength(), actWeekItems.GetArrayLength());
                itemCount += expWeekItems.GetArrayLength();

                for (var i = 0; i < expWeekItems.GetArrayLength(); i++)
                {
                    Assert.Equal(expWeekItems[i].GetProperty("title").GetString(), actWeekItems[i].GetProperty("title").GetString());
                    Assert.Equal(expWeekItems[i].GetProperty("resourceUrl").GetString(), actWeekItems[i].GetProperty("resourceUrl").GetString());
                }
            }

            Assert.Equal(itemCount, act.GetProperty("itemCount").GetInt32());
        }
    }

    private static List<TestWeek> BuildWeeks(
        int weekCount, int itemsPerWeek, string weekName = "Tuần", string itemTitle = "Mục", string? url = null, string? description = null) =>
        Enumerable.Range(1, weekCount)
            .Select(w => new TestWeek(
                weekCount == 1 ? weekName : $"{weekName} {w}",
                Enumerable.Range(1, itemsPerWeek)
                    .Select(i => new TestItem(itemsPerWeek == 1 ? itemTitle : $"{itemTitle} {i}", url, description))
                    .ToList()))
            .ToList();

    private static object BuildTemplateObject(
        string id, string title, string description, List<TestWeek> weeks, string? category = "programming", string? level = "beginner") =>
        new
        {
            id,
            title,
            description,
            category,
            level,
            weeks = weeks.Select(w => new
            {
                name = w.Name,
                items = w.Items.Select(i => new { title = i.Title, resourceUrl = i.ResourceUrl, descriptionMd = i.DescriptionMd }),
            }),
        };

    private static string BuildSingleTemplateJson(string id, string title, string description, List<TestWeek> weeks) =>
        BuildTemplatesJson(BuildTemplateObject(id, title, description, weeks));

    private static string BuildClassified(string? category, string? level) =>
        BuildTemplatesJson(BuildTemplateObject("phan-loai", "T", "D", BuildWeeks(1, 1), category, level));

    private static string BuildDescribed(string? description) =>
        BuildSingleTemplateJson("mo-ta", "T", "D", BuildWeeks(1, 1, description: description));

    private static string BuildTemplatesJson(params object[] items) =>
        JsonSerializer.Serialize(new { items });

    private async Task SetUserLanguageAsync(Guid userId, UiLanguage language)
    {
        await using var db = database.CreateContext();
        var updated = await db.Users
            .Where(u => u.Id == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.UiLanguage, language), Ct);
        Assert.Equal(1, updated);
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "RoadmapTemplateTest/1.0", IPAddress.Parse("10.12.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<Guid> CreateFromTemplateAndGetIdAsync(
        string token, string templateId, HttpStatusCode expectedStatus = HttpStatusCode.Created)
    {
        using var res = await PostFromTemplateAsync(token, templateId);
        Assert.Equal(expectedStatus, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
    }

    private async Task<HttpResponseMessage> GetTemplatesAsync(string token, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.GetAsync("/api/roadmap-templates", Ct);
    }

    private async Task<HttpResponseMessage> PostFromTemplateAsync(string token, string? templateId, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync("/api/roadmaps/from-template", new { templateId }, Ct);
    }

    private async Task<HttpResponseMessage> GetRoadmapAsync(string token, Guid id)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.3");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.GetAsync($"/api/roadmaps/{id}", Ct);
    }

    private async Task<HttpResponseMessage> PatchWeekAsync(string token, Guid weekId, string name, int version)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.4");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsJsonAsync($"/api/weeks/{weekId}", new { name, version }, Ct);
    }

    private async Task<HttpResponseMessage> PatchItemAsync(string token, Guid itemId, string status, int version)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.5");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsJsonAsync($"/api/items/{itemId}", new { status, version }, Ct);
    }

    private async Task<HttpResponseMessage> PatchLanguageAsync(string token, string uiLanguage)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.6");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsJsonAsync("/api/me/preferences", new { uiLanguage }, Ct);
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

    [Fact]
    public async Task Sync_content_updates_lesson_markdown_and_play_key_without_touching_progress()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await CreateFromTemplateAndGetIdAsync(token, "chinese");

        Guid firstItemId;
        await using (var db = database.CreateContext())
        {
            firstItemId = await db.Items.AsNoTracking()
                .Where(i => i.RoadmapId == roadmapId && i.UserId == user.Id)
                .Join(db.Weeks, i => i.WeekId, w => w.Id, (i, w) => new { w.Position, ItemPos = i.Position, i.Id })
                .OrderBy(x => x.Position).ThenBy(x => x.ItemPos)
                .Select(x => x.Id)
                .FirstAsync(Ct);

            await db.Items.Where(i => i.Id == firstItemId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(i => i.DescriptionMd, "old stub")
                    .SetProperty(i => i.PlayKey, (string?)null)
                    .SetProperty(i => i.Status, ItemStatus.Done), Ct);
        }

        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.9");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var syncRes = await client.PostAsync($"/api/roadmaps/{roadmapId}/sync-content", null, Ct);
        Assert.Equal(HttpStatusCode.OK, syncRes.StatusCode);
        var payload = await syncRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(1, payload.GetProperty("updatedItems").GetInt32());

        await using (var db = database.CreateContext())
        {
            var refreshed = await db.Items.AsNoTracking().FirstAsync(i => i.Id == firstItemId, Ct);
            Assert.NotEqual("old stub", refreshed.DescriptionMd);
            Assert.Equal(PlayPolicy.ToneTrack, refreshed.PlayKey);
            Assert.Equal(ItemStatus.Done, refreshed.Status);
        }
    }

    private sealed record TestWeek(string Name, List<TestItem> Items);

    private sealed record TestItem(string Title, string? ResourceUrl, string? DescriptionMd = null);

    public sealed class TemplateHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class FailItemInsertInterceptor : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            ThrowIfItemInsert(command);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            ThrowIfItemInsert(command);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private void ThrowIfItemInsert(DbCommand command)
        {
            if (command.CommandText.Contains("INSERT INTO items", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                throw new InvalidOperationException("Lỗi giả lập khi ghi items từ mẫu");
            }
        }
    }
}
