using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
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

// FR-03, FR-14, NFR-02, NFR-07, BR-19, BR-20, BR-21, BR-23, BR-27, TC-11, TC-12.
public sealed class RoadmapTests : IClassFixture<RoadmapTests.RoadmapHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly RoadmapHost host;

    public RoadmapTests(RoadmapHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC11_A_tao_lo_trinh_B_xem_chi_tiet_va_doi_ten_tra_404()
    {
        // Đổi bỏ lọc user_id ở chi tiết hoặc đổi tên thì B truy cập được dữ liệu của A và test đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenB = await CreateAccessTokenAsync(userB.Id);
        var title = $"Fullstack Bí Mật {Guid.NewGuid():N}";

        Guid roadmapId;
        var logsBefore = host.Logs.Lines.Count;
        using (var createRes = await PostRoadmapAsync(tokenA, title))
        {
            Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
            var body = await createRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            roadmapId = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/roadmaps/{roadmapId}", createRes.Headers.Location?.OriginalString);
            Assert.Equal(title, body.GetProperty("title").GetString());
            Assert.Equal(0, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
            Assert.Equal(userA.Id, stored.UserId);
            Assert.Equal(title, stored.Title);
            Assert.Equal(0, stored.StructureVersion);
            Assert.Equal(BaseTime, stored.CreatedAt);
            Assert.Equal(BaseTime, stored.UpdatedAt);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        using (var getB = await GetRoadmapAsync(tokenB, roadmapId))
        {
            await ProblemAssert.IsAsync(getB, HttpStatusCode.NotFound, "not_found");
        }

        using (var patchB = await PatchRoadmapAsync(tokenB, roadmapId, "Tên B sửa"))
        {
            await ProblemAssert.IsAsync(patchB, HttpStatusCode.NotFound, "not_found");
        }

        await using (var db = database.CreateContext())
        {
            var still = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
            Assert.Equal(title, still.Title);
            Assert.Equal(BaseTime, still.UpdatedAt);
        }

        // NFR-07: không ghi tên lộ trình vào log ứng dụng.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line => line.Contains(title, StringComparison.Ordinal));
    }

    [Fact]
    public async Task Tao_hai_lo_trinh_trung_ten_deu_201_id_khac_nhau()
    {
        // Đổi thêm ràng buộc unique tên lộ trình thì lần tạo thứ hai đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        Guid id1;
        Guid id2;
        using (var res1 = await PostRoadmapAsync(token, "Fullstack .NET"))
        {
            Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
            id1 = (await res1.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var res2 = await PostRoadmapAsync(token, "Fullstack .NET"))
        {
            Assert.Equal(HttpStatusCode.Created, res2.StatusCode);
            id2 = (await res2.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        Assert.NotEqual(id1, id2);
        await using var db = database.CreateContext();
        Assert.Equal(2, await db.Roadmaps.AsNoTracking().CountAsync(r => r.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Danh_sach_chi_tra_lo_trinh_chua_xoa_cua_user_va_xep_updated_at_giam_dan()
    {
        // Đổi bỏ lọc user_id, bỏ lọc thùng rác hoặc đổi thứ tự updated_at DESC, id DESC thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var userC = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenC = await CreateAccessTokenAsync(userC.Id);

        var olderId = await SeedRoadmapAsync(userA.Id, "Cũ nhất", BaseTime);
        var tieId1 = Guid.Parse("01900000-0000-7000-8000-000000000001");
        var tieId2 = Guid.Parse("01900000-0000-7000-8000-000000000002");
        await SeedRoadmapWithIdAsync(tieId1, userA.Id, "Cùng giờ 1", BaseTime.AddMinutes(10));
        await SeedRoadmapWithIdAsync(tieId2, userA.Id, "Cùng giờ 2", BaseTime.AddMinutes(10));
        await SeedRoadmapAsync(userA.Id, "Trong thùng rác", BaseTime.AddMinutes(20), deletedAt: BaseTime.AddMinutes(21));
        await SeedRoadmapAsync(userB.Id, "Của người B", BaseTime.AddMinutes(30));

        using (var resA = await ListRoadmapsAsync(tokenA))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var items = (await resA.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal(3, items.GetArrayLength());
            Assert.Equal(tieId2, items[0].GetProperty("id").GetGuid());
            Assert.Equal(tieId1, items[1].GetProperty("id").GetGuid());
            Assert.Equal(olderId, items[2].GetProperty("id").GetGuid());
        }

        using (var resC = await ListRoadmapsAsync(tokenC))
        {
            Assert.Equal(HttpStatusCode.OK, resC.StatusCode);
            var items = (await resC.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal(0, items.GetArrayLength());
        }
    }

    [Fact]
    public async Task Doi_ten_lo_trinh_cu_nhat_day_len_dau_danh_sach()
    {
        // Đổi không cập nhật updated_at khi đổi tên thì lộ trình cũ không lên đầu danh sách và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var id1 = await CreateRoadmapAndGetIdAsync(token, "Lộ trình 1");
        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        var id2 = await CreateRoadmapAndGetIdAsync(token, "Lộ trình 2");

        using (var before = await ListRoadmapsAsync(token))
        {
            var items = (await before.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal([id2, id1], [items[0].GetProperty("id").GetGuid(), items[1].GetProperty("id").GetGuid()]);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var rename = await PatchRoadmapAsync(token, id1, "Lộ trình 1 đã đổi"))
        {
            Assert.Equal(HttpStatusCode.OK, rename.StatusCode);
            var body = await rename.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(id1, body.GetProperty("id").GetGuid());
            Assert.Equal("Lộ trình 1 đã đổi", body.GetProperty("title").GetString());
            Assert.Equal(BaseTime.AddMinutes(2), body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        await using (var db = database.CreateContext())
        {
            var updated = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == id1, Ct);
            Assert.Equal("Lộ trình 1 đã đổi", updated.Title);
            Assert.Equal(BaseTime.AddMinutes(2), updated.UpdatedAt);
            Assert.Equal(0, updated.StructureVersion);
        }

        using (var after = await ListRoadmapsAsync(token))
        {
            var items = (await after.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal([id1, id2], [items[0].GetProperty("id").GetGuid(), items[1].GetProperty("id").GetGuid()]);
        }
    }

    [Fact]
    public async Task Id_khong_ton_tai_trong_thung_rac_va_cua_nguoi_khac_tra_404_giong_nhau()
    {
        // Đổi mã lỗi hoặc thông điệp khác nhau giữa không tồn tại, thùng rác và của người khác thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var trashedId = await SeedRoadmapAsync(userA.Id, "Đã xóa", BaseTime, deletedAt: BaseTime.AddMinutes(1));
        var otherId = await SeedRoadmapAsync(userB.Id, "Của B", BaseTime);

        JsonElement getMissing;
        JsonElement getTrashed;
        JsonElement getOther;
        using (var r1 = await GetRoadmapAsync(tokenA, missingId))
        {
            getMissing = await ProblemAssert.IsAsync(r1, HttpStatusCode.NotFound, "not_found");
        }

        using (var r2 = await GetRoadmapAsync(tokenA, trashedId))
        {
            getTrashed = await ProblemAssert.IsAsync(r2, HttpStatusCode.NotFound, "not_found");
        }

        using (var r3 = await GetRoadmapAsync(tokenA, otherId))
        {
            getOther = await ProblemAssert.IsAsync(r3, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(getMissing, getTrashed);
        AssertSameProblemExceptTraceId(getMissing, getOther);

        JsonElement patchMissing;
        JsonElement patchTrashed;
        JsonElement patchOther;
        using (var p1 = await PatchRoadmapAsync(tokenA, missingId, "Tên mới"))
        {
            patchMissing = await ProblemAssert.IsAsync(p1, HttpStatusCode.NotFound, "not_found");
        }

        using (var p2 = await PatchRoadmapAsync(tokenA, trashedId, "Tên mới"))
        {
            patchTrashed = await ProblemAssert.IsAsync(p2, HttpStatusCode.NotFound, "not_found");
        }

        using (var p3 = await PatchRoadmapAsync(tokenA, otherId, "Tên mới"))
        {
            patchOther = await ProblemAssert.IsAsync(p3, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(patchMissing, patchTrashed);
        AssertSameProblemExceptTraceId(patchMissing, patchOther);

        using (var enRes = await GetRoadmapAsync(tokenA, otherId, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(enRes, HttpStatusCode.NotFound, "not_found");
            Assert.Equal("Not found", body.GetProperty("title").GetString());
        }
    }

    [Fact]
    public async Task TC12_Tinh_phan_tram_tuan_va_lo_trinh_bo_qua_in_progress()
    {
        // Đổi tính in_progress là done hoặc sai công thức tuần/lộ trình thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-12", BaseTime, structureVersion: 5);
        var week1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1", rowVersion: 4);
        var week2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2", rowVersion: 2);
        var item1 = await SeedItemAsync(user.Id, roadmapId, week1, position: 1, "Mục xong", ItemStatus.Done, rowVersion: 3);
        var item2 = await SeedItemAsync(user.Id, roadmapId, week1, position: 2, "Mục đang làm", ItemStatus.InProgress, rowVersion: 1);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 1, "Mục chờ 1", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 2, "Mục chờ 2", ItemStatus.Todo);

        using (var detailRes = await GetRoadmapAsync(token, roadmapId))
        {
            Assert.Equal(HttpStatusCode.OK, detailRes.StatusCode);
            var body = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(5, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(25, body.GetProperty("percent").GetInt32());
            Assert.Equal(1, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(4, body.GetProperty("totalCount").GetInt32());

            var weeks = body.GetProperty("weeks");
            Assert.Equal(2, weeks.GetArrayLength());
            Assert.Equal(50, weeks[0].GetProperty("percent").GetInt32());
            Assert.Equal(4, weeks[0].GetProperty("version").GetInt32());
            Assert.Equal(item1, weeks[0].GetProperty("items")[0].GetProperty("id").GetGuid());
            Assert.Equal("done", weeks[0].GetProperty("items")[0].GetProperty("status").GetString());
            Assert.Equal(3, weeks[0].GetProperty("items")[0].GetProperty("version").GetInt32());
            Assert.Equal(item2, weeks[0].GetProperty("items")[1].GetProperty("id").GetGuid());
            Assert.Equal("in_progress", weeks[0].GetProperty("items")[1].GetProperty("status").GetString());

            Assert.Equal(0, weeks[1].GetProperty("percent").GetInt32());
            Assert.Equal("todo", weeks[1].GetProperty("items")[0].GetProperty("status").GetString());
        }

        using (var listRes = await ListRoadmapsAsync(token))
        {
            Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
            var item = (await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items")[0];
            Assert.Equal(25, item.GetProperty("percent").GetInt32());
            Assert.Equal(1, item.GetProperty("doneCount").GetInt32());
            Assert.Equal(4, item.GetProperty("totalCount").GetInt32());
        }
    }

    [Fact]
    public async Task Tuan_rong_tra_percent_null_va_muc_trong_thung_rac_khong_tinh_vao_phan_tram()
    {
        // Đổi tuần rỗng trả 0 hoặc bỏ lọc thùng rác trên items thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Có tuần rỗng", BaseTime);
        await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Rỗng");
        var week2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Có mục");
        await SeedItemAsync(user.Id, roadmapId, week2, position: 1, "Còn sống xong", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 2, "Đã xóa xong", ItemStatus.Done, deletedAt: BaseTime);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 3, "Đã xóa chờ", ItemStatus.Todo, deletedAt: BaseTime);

        var emptyRoadmapId = await SeedRoadmapAsync(user.Id, "Lộ trình rỗng", BaseTime.AddMinutes(-1));

        using (var detailRes = await GetRoadmapAsync(token, roadmapId))
        {
            Assert.Equal(HttpStatusCode.OK, detailRes.StatusCode);
            var body = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(100, body.GetProperty("percent").GetInt32());
            Assert.Equal(1, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(1, body.GetProperty("totalCount").GetInt32());

            var weeks = body.GetProperty("weeks");
            Assert.Equal(JsonValueKind.Null, weeks[0].GetProperty("percent").ValueKind);
            Assert.Equal(0, weeks[0].GetProperty("items").GetArrayLength());
            Assert.Equal(100, weeks[1].GetProperty("percent").GetInt32());
            Assert.Equal(1, weeks[1].GetProperty("items").GetArrayLength());
        }

        using (var emptyDetailRes = await GetRoadmapAsync(token, emptyRoadmapId))
        {
            var body = await emptyDetailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("percent").ValueKind);
            Assert.Equal(0, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(0, body.GetProperty("totalCount").GetInt32());
            Assert.Equal(0, body.GetProperty("weeks").GetArrayLength());
        }

        using (var listRes = await ListRoadmapsAsync(token))
        {
            var items = (await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.Equal(100, items[0].GetProperty("percent").GetInt32());
            Assert.Equal(JsonValueKind.Null, items[1].GetProperty("percent").ValueKind);
        }
    }

    [Fact]
    public async Task Tuan_va_muc_luu_khong_theo_thu_tu_van_tra_dung_position()
    {
        // Đổi bỏ OrderBy(Position) ở tuần hoặc mục thì thứ tự trả về lệch và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Xếp theo position", BaseTime);
        var week3 = await SeedWeekAsync(user.Id, roadmapId, position: 3, name: "Tuần 3");
        var week1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");

        await SeedItemAsync(user.Id, roadmapId, week1, position: 30, "Mục 30", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, week1, position: 10, "Mục 10", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, week1, position: 20, "Mục 20", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, week3, position: 1, "Mục tuần 3", ItemStatus.Todo);

        using var res = await GetRoadmapAsync(token, roadmapId);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var weeks = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("weeks");
        Assert.Equal([1, 2, 3], [weeks[0].GetProperty("position").GetInt32(), weeks[1].GetProperty("position").GetInt32(), weeks[2].GetProperty("position").GetInt32()]);

        var w1Items = weeks[0].GetProperty("items");
        Assert.Equal([10, 20, 30], [w1Items[0].GetProperty("position").GetInt32(), w1Items[1].GetProperty("position").GetInt32(), w1Items[2].GetProperty("position").GetInt32()]);
    }

    [Fact]
    public async Task Dem_ghi_chu_va_loi_bo_qua_thung_rac_va_cua_nguoi_khac()
    {
        // Đổi bỏ lọc thùng rác hoặc bỏ lọc user_id ở NoteItemCounter/ErrorLogItemCounter thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var roadmapId = await SeedRoadmapAsync(userA.Id, "Có ghi chú và lỗi", BaseTime);
        var weekId = await SeedWeekAsync(userA.Id, roadmapId, position: 1, name: "Tuần 1");
        var item1 = await SeedItemAsync(userA.Id, roadmapId, weekId, position: 1, "Mục 1", ItemStatus.Todo);
        var item2 = await SeedItemAsync(userA.Id, roadmapId, weekId, position: 2, "Mục 2", ItemStatus.Todo);

        await SeedNoteAsync(userA.Id, item1, "Ghi chú 1");
        await SeedNoteAsync(userA.Id, item1, "Ghi chú 2");
        await SeedNoteAsync(userA.Id, item1, "Ghi chú đã xóa", deletedAt: BaseTime);
        await SeedNoteAsync(userB.Id, item1, "Ghi chú của B");

        await SeedErrorLogAsync(userA.Id, item1, "Lỗi 1");
        await SeedErrorLogAsync(userA.Id, item1, "Lỗi đã xóa", deletedAt: BaseTime);
        await SeedErrorLogAsync(userB.Id, item1, "Lỗi của B");

        using var res = await GetRoadmapAsync(tokenA, roadmapId);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var items = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("weeks")[0].GetProperty("items");

        Assert.Equal(item1, items[0].GetProperty("id").GetGuid());
        Assert.Equal(2, items[0].GetProperty("noteCount").GetInt32());
        Assert.Equal(1, items[0].GetProperty("errorLogCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, items[0].GetProperty("playKey").ValueKind);

        Assert.Equal(item2, items[1].GetProperty("id").GetGuid());
        Assert.Equal(0, items[1].GetProperty("noteCount").GetInt32());
        Assert.Equal(0, items[1].GetProperty("errorLogCount").GetInt32());
    }

    [Fact]
    public async Task Khong_N_cong_1_so_cau_lenh_SQL_bang_nhau_khi_tang_lo_trinh_va_muc()
    {
        // Đổi truy vấn danh sách hoặc chi tiết sang vòng lặp gọi DB theo từng lộ trình/mục thì đỏ.
        var counter = new SqlCountingInterceptor();
        await using var customApi = CreateCustomHost(counter);

        var user1 = await database.AddUserAsync(Ct);
        var user10 = await database.AddUserAsync(Ct);
        var token1 = await CreateAccessTokenAsync(user1.Id);
        var token10 = await CreateAccessTokenAsync(user10.Id);

        var smallRoadmapId = await SeedRoadmapWithItemsAsync(user1.Id, "Nhỏ", weekCount: 1, itemsPerWeek: 1);
        for (var i = 0; i < 10; i++)
        {
            await SeedRoadmapWithItemsAsync(user10.Id, $"Lộ trình {i}", weekCount: 1, itemsPerWeek: 2);
        }

        var bigRoadmapId = await SeedRoadmapWithItemsAsync(user10.Id, "Lớn", weekCount: 4, itemsPerWeek: 5);

        int list1Count;
        using (var c1 = customApi.CreateBffClient(clientIp: "10.9.0.1"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token1);
            counter.Reset();
            using var res = await c1.GetAsync("/api/roadmaps", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            list1Count = counter.Count;
        }

        int list10Count;
        using (var c10 = customApi.CreateBffClient(clientIp: "10.9.0.2"))
        {
            c10.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token10);
            counter.Reset();
            using var res = await c10.GetAsync("/api/roadmaps", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            list10Count = counter.Count;
        }

        Assert.True(list1Count > 0, "Phải đếm được câu SQL truy vấn danh sách lộ trình.");
        Assert.Equal(list1Count, list10Count);

        int detailSmallCount;
        using (var c1 = customApi.CreateBffClient(clientIp: "10.9.0.3"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token1);
            counter.Reset();
            using var res = await c1.GetAsync($"/api/roadmaps/{smallRoadmapId}", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            detailSmallCount = counter.Count;
        }

        int detailBigCount;
        using (var c10 = customApi.CreateBffClient(clientIp: "10.9.0.4"))
        {
            c10.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token10);
            counter.Reset();
            using var res = await c10.GetAsync($"/api/roadmaps/{bigRoadmapId}", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            detailBigCount = counter.Count;
        }

        Assert.True(detailSmallCount > 0, "Phải đếm được câu SQL truy vấn chi tiết lộ trình.");
        Assert.Equal(detailSmallCount, detailBigCount);
    }

    [Fact]
    public async Task Tao_va_doi_ten_ghi_nhat_ky_hoat_dong_dung_user_roadmap_truoc_sau()
    {
        // Đổi bỏ gọi IActivityLog.Record hoặc sai before/after thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        Guid roadmapId;
        using (var created = await PostRoadmapAsync(token, "Ban đầu"))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            roadmapId = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        using (var renamed = await PatchRoadmapAsync(token, roadmapId, "Tên mới"))
        {
            Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        }

        await using var db = database.CreateContext();
        var logs = await db.ActivityLogs.AsNoTracking()
            .Where(l => l.RoadmapId == roadmapId)
            .OrderBy(l => l.OccurredAt)
            .ToListAsync(Ct);

        Assert.Equal(2, logs.Count);

        Assert.Equal(user.Id, logs[0].UserId);
        Assert.Equal(roadmapId, logs[0].RoadmapId);
        Assert.Equal(ActivityEntityType.Roadmap, logs[0].EntityType);
        Assert.Equal(roadmapId, logs[0].EntityId);
        Assert.Equal(ActivityAction.Created, logs[0].Action);
        Assert.Null(logs[0].Before);
        using (var afterDoc = JsonDocument.Parse(logs[0].After!))
        {
            Assert.Equal("Ban đầu", afterDoc.RootElement.GetProperty("title").GetString());
        }

        Assert.Equal(BaseTime, logs[0].OccurredAt);

        Assert.Equal(user.Id, logs[1].UserId);
        Assert.Equal(roadmapId, logs[1].RoadmapId);
        Assert.Equal(ActivityEntityType.Roadmap, logs[1].EntityType);
        Assert.Equal(roadmapId, logs[1].EntityId);
        Assert.Equal(ActivityAction.Updated, logs[1].Action);
        using (var beforeDoc = JsonDocument.Parse(logs[1].Before!))
        {
            Assert.Equal("Ban đầu", beforeDoc.RootElement.GetProperty("title").GetString());
        }

        using (var afterDoc = JsonDocument.Parse(logs[1].After!))
        {
            Assert.Equal("Tên mới", afterDoc.RootElement.GetProperty("title").GetString());
        }

        Assert.Equal(BaseTime.AddMinutes(4), logs[1].OccurredAt);
    }

    [Fact]
    public async Task Ghi_nhat_ky_loi_rollback_ca_tao_va_doi_ten()
    {
        // Đổi tách ghi lộ trình và ghi nhật ký ra hai transaction riêng thì dữ liệu vẫn lưu và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var existingId = await SeedRoadmapAsync(user.Id, "Tên gốc", BaseTime);

        var interceptor = new FailActivityLogInsertInterceptor();
        await using var failingApi = CreateCustomHost(interceptor);

        using (var client = failingApi.CreateBffClient(clientIp: "10.9.1.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var createRes = await client.PostAsJsonAsync("/api/roadmaps", new { title = "Không được lưu" }, Ct);
            await ProblemAssert.IsAsync(createRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn lệnh ghi activity_logs khi tạo.");

            interceptor.Reset();
            host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
            using var renameRes = await client.PatchAsJsonAsync($"/api/roadmaps/{existingId}", new { title = "Không được đổi" }, Ct);
            await ProblemAssert.IsAsync(renameRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn lệnh ghi activity_logs khi đổi tên.");
        }

        await using var db = database.CreateContext();
        var roadmaps = await db.Roadmaps.AsNoTracking().Where(r => r.UserId == user.Id).ToListAsync(Ct);
        Assert.Single(roadmaps);
        Assert.Equal(existingId, roadmaps[0].Id);
        Assert.Equal("Tên gốc", roadmaps[0].Title);
        Assert.Equal(BaseTime, roadmaps[0].UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Doi_ten_khi_structure_version_tang_giua_chung_tra_200_va_giu_structure_version_moi()
    {
        // Đổi sang EF Update thường kiểm concurrency token StructureVersion thì lần đổi tên trả 500/409 và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Tên cũ", BaseTime, structureVersion: 0);

        await using var lockConn = new NpgsqlConnection(database.ApiConnectionString);
        await lockConn.OpenAsync(Ct);
        await using var tx = await lockConn.BeginTransactionAsync(Ct);
        await using (var bump = new NpgsqlCommand(
            "UPDATE roadmaps SET structure_version = structure_version + 1 WHERE id = @id", lockConn, tx))
        {
            bump.Parameters.AddWithValue("id", roadmapId);
            Assert.Equal(1, await bump.ExecuteNonQueryAsync(Ct));
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        var renameTask = PatchRoadmapAsync(token, roadmapId, "Tên mới");

        var observedLockWait = await WaitForRoadmapLockAsync(database.ApiConnectionString, Ct);
        await tx.CommitAsync(Ct);

        Assert.True(observedLockWait, "PATCH phải chờ khóa dòng roadmaps trong khi structure_version đang đổi.");

        using (var res = await renameTask)
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Tên mới", body.GetProperty("title").GetString());
            Assert.Equal(BaseTime.AddMinutes(3), body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        await using var db = database.CreateContext();
        var updated = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
        Assert.Equal("Tên mới", updated.Title);
        Assert.Equal(1, updated.StructureVersion);
        Assert.Equal(BaseTime.AddMinutes(3), updated.UpdatedAt);

        var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.RoadmapId == roadmapId, Ct);
        Assert.Equal(ActivityAction.Updated, log.Action);
        using (var beforeDoc = JsonDocument.Parse(log.Before!))
        {
            Assert.Equal("Tên cũ", beforeDoc.RootElement.GetProperty("title").GetString());
        }

        using (var afterDoc = JsonDocument.Parse(log.After!))
        {
            Assert.Equal("Tên mới", afterDoc.RootElement.GetProperty("title").GetString());
        }
    }

    [Fact]
    public void TryGetUserId_bat_buoc_du_sub_va_sid_hop_le()
    {
        // Bỏ kiểm claim sid trong ClaimsPrincipalExtensions.TryGetUserId thì đỏ.
        var expectedUserId = Guid.CreateVersion7();
        var sessionId = Guid.CreateVersion7();

        var valid = PrincipalWith(new Claim("sub", expectedUserId.ToString()), new Claim("sid", sessionId.ToString()));
        Assert.True(valid.TryGetUserId(out var actualUserId));
        Assert.Equal(expectedUserId, actualUserId);

        var invalidCases = new[]
        {
            PrincipalWith(),
            PrincipalWith(new Claim("sid", sessionId.ToString())),
            PrincipalWith(new Claim("sub", "khong-phai-guid"), new Claim("sid", sessionId.ToString())),
            PrincipalWith(new Claim("sub", expectedUserId.ToString())),
            PrincipalWith(new Claim("sub", expectedUserId.ToString()), new Claim("sid", "khong-phai-guid")),
        };

        foreach (var principal in invalidCases)
        {
            Assert.False(principal.TryGetUserId(out var parsed));
            Assert.Equal(Guid.Empty, parsed);
        }

        static ClaimsPrincipal PrincipalWith(params Claim[] claims) =>
            new(new ClaimsIdentity(claims, authenticationType: "Bearer"));
    }

    [Fact]
    public async Task Chi_tiet_lo_trinh_khong_doc_muc_thuoc_tuan_da_xoa()
    {
        // Bỏ lọc weekIds.Contains(i.WeekId) ở GetDetailAsync thì vẫn đọc mục thuộc tuần đã xóa và gọi thêm 2 câu đếm (counter.Count = 5).
        var counter = new SqlCountingInterceptor();
        await using var customApi = CreateCustomHost(counter);

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Tuần đã xóa có mục", BaseTime);
        await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần còn rỗng");
        var trashedWeek = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần đã xóa", deletedAt: BaseTime);
        await SeedItemAsync(user.Id, roadmapId, trashedWeek, position: 1, "Mục còn sống trong tuần xóa", ItemStatus.Done);

        using var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        counter.Reset();

        using var res = await client.GetAsync($"/api/roadmaps/{roadmapId}", Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(0, body.GetProperty("totalCount").GetInt32());
        Assert.Equal(0, body.GetProperty("doneCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("percent").ValueKind);
        Assert.Equal(3, counter.Count);
    }

    [Fact]
    public async Task Doi_ten_khong_doi_chi_doc_db_mot_lan()
    {
        // Đọc lại roadmaps lần thứ hai khi tên không đổi thì counter.Count > 1 và test đỏ.
        var counter = new SqlCountingInterceptor();
        await using var customApi = CreateCustomHost(counter);

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Tên không đổi", BaseTime);

        using var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        counter.Reset();

        using var res = await client.PatchAsJsonAsync($"/api/roadmaps/{roadmapId}", new { title = "  Tên không đổi  " }, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("Tên không đổi", body.GetProperty("title").GetString());
        Assert.Equal(BaseTime, body.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(1, counter.Count);

        await using var db = database.CreateContext();
        Assert.False(await db.ActivityLogs.AsNoTracking().AnyAsync(l => l.RoadmapId == roadmapId, Ct));
    }

    [Fact]
    public async Task Tuan_trong_thung_rac_danh_sach_va_chi_tiet_dem_giong_nhau()
    {
        // Bỏ lọc tuần đã xóa khi đếm ở danh sách thì danh sách ra 1/2 còn chi tiết ra 0/1 và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Có tuần đã xóa", BaseTime);
        var liveWeek = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Còn");
        var trashedWeek = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Đã xóa", deletedAt: BaseTime);
        await SeedItemAsync(user.Id, roadmapId, liveWeek, position: 1, "Chờ", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, trashedWeek, position: 1, "Xong", ItemStatus.Done);

        using var listRes = await ListRoadmapsAsync(token);
        using var detailRes = await GetRoadmapAsync(token, roadmapId);
        var inList = (await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items")[0];
        var detail = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);

        Assert.Equal(1, detail.GetProperty("weeks").GetArrayLength());
        foreach (var body in new[] { inList, detail })
        {
            Assert.Equal(0, body.GetProperty("percent").GetInt32());
            Assert.Equal(0, body.GetProperty("doneCount").GetInt32());
            Assert.Equal(1, body.GetProperty("totalCount").GetInt32());
        }
    }

    [Theory]
    [InlineData("{\"title\":123}")]
    [InlineData("{\"title\":[]}")]
    [InlineData("{}")]
    [InlineData("null")]
    [InlineData("{")]
    [InlineData("")]
    public async Task Body_sai_kieu_hoac_hong_tra_400_o_tao_va_doi_ten(string json)
    {
        // Để body sai kiểu trả 500, hoặc kiểm quyền sở hữu (404) trước khi kiểm tên (400), thì đỏ.
        var user = await database.AddUserAsync(Ct);
        using var client = host.Api.CreateBffClient(clientIp: "10.9.8.7");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await CreateAccessTokenAsync(user.Id));

        using (var createRes = await client.PostAsync("/api/roadmaps", JsonBody(json), Ct))
        {
            await ProblemAssert.IsAsync(createRes, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var renameRes = await client.PatchAsync($"/api/roadmaps/{Guid.CreateVersion7()}", JsonBody(json), Ct))
        {
            await ProblemAssert.IsAsync(renameRes, HttpStatusCode.BadRequest, "validation_failed");
        }

        await using var db = database.CreateContext();
        Assert.False(await db.Roadmaps.AsNoTracking().AnyAsync(r => r.UserId == user.Id, Ct));

        static StringContent JsonBody(string raw) => new(raw, System.Text.Encoding.UTF8, "application/json");
    }

    [Theory]
    [InlineData("Tên cũ")]
    [InlineData("  Tên cũ  ")]
    public async Task Doi_sang_dung_ten_cu_tra_200_khong_ghi_gi(string title)
    {
        // Vẫn ghi updated_at hoặc nhật ký khi tên không đổi thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Tên cũ", BaseTime);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var res = await PatchRoadmapAsync(token, roadmapId, title))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Tên cũ", body.GetProperty("title").GetString());
            Assert.Equal(BaseTime, body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        await using var db = database.CreateContext();
        Assert.Equal(BaseTime, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).UpdatedAt);
        Assert.False(await db.ActivityLogs.AsNoTracking().AnyAsync(l => l.RoadmapId == roadmapId, Ct));
    }

    [Fact]
    public async Task Lo_trinh_bi_xoa_trong_luc_doi_ten_cho_khoa_tra_404()
    {
        // Bỏ lọc thùng rác ở cả câu khóa dòng lẫn câu UPDATE thì đổi được tên lộ trình đã xóa và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Sắp bị xóa", BaseTime);

        await using var otherConn = new NpgsqlConnection(database.ApiConnectionString);
        await otherConn.OpenAsync(Ct);
        await using var tx = await otherConn.BeginTransactionAsync(Ct);
        await using (var trash = new NpgsqlCommand("UPDATE roadmaps SET deleted_at = now() WHERE id = @id", otherConn, tx))
        {
            trash.Parameters.AddWithValue("id", roadmapId);
            Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
        }

        var renameTask = PatchRoadmapAsync(token, roadmapId, "Tên mới");
        var observedLockWait = await WaitForRoadmapLockAsync(database.ApiConnectionString, Ct);
        await tx.CommitAsync(Ct);
        Assert.True(observedLockWait, "PATCH phải chờ nơi kia xóa xong.");

        using (var res = await renameTask)
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await using var db = database.CreateContext();
        Assert.Equal("Sắp bị xóa", (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).Title);
        Assert.False(await db.ActivityLogs.AsNoTracking().AnyAsync(l => l.RoadmapId == roadmapId, Ct));
    }

    [Fact]
    public async Task Hai_noi_cung_doi_ten_nhat_ky_ghi_dung_ten_ngay_truoc_do()
    {
        // Bỏ khóa dòng khi đọc tên cũ thì before ghi "Tên gốc" thay vì tên nơi kia vừa lưu và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Tên gốc", BaseTime);

        await using var otherConn = new NpgsqlConnection(database.ApiConnectionString);
        await otherConn.OpenAsync(Ct);
        await using var tx = await otherConn.BeginTransactionAsync(Ct);
        await using (var rename = new NpgsqlCommand("UPDATE roadmaps SET title = 'Tên nơi kia' WHERE id = @id", otherConn, tx))
        {
            rename.Parameters.AddWithValue("id", roadmapId);
            Assert.Equal(1, await rename.ExecuteNonQueryAsync(Ct));
        }

        var renameTask = PatchRoadmapAsync(token, roadmapId, "Tên lưu sau");
        var observedLockWait = await WaitForRoadmapLockAsync(database.ApiConnectionString, Ct);

        // Giờ lưu phải là giờ sau khi hết chờ khóa, không phải giờ lúc request tới.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        await tx.CommitAsync(Ct);
        Assert.True(observedLockWait, "PATCH phải chờ nơi kia lưu xong.");

        using (var res = await renameTask)
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        await using var db = database.CreateContext();
        var stored = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
        Assert.Equal("Tên lưu sau", stored.Title);
        Assert.Equal(BaseTime.AddMinutes(2), stored.UpdatedAt);
        var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.RoadmapId == roadmapId, Ct);
        using var before = JsonDocument.Parse(log.Before!);
        Assert.Equal("Tên nơi kia", before.RootElement.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Thieu_Bearer_o_ca_4_API_tra_401_unauthenticated()
    {
        // Đổi bỏ RequireAuthorization ở bất kỳ API nào trong 4 API thì đỏ.
        var id = Guid.CreateVersion7();
        using var client = host.Api.CreateBffClient(clientIp: "10.9.2.1");

        using (var list = await client.GetAsync("/api/roadmaps", Ct))
        {
            await ProblemAssert.IsAsync(list, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var create = await client.PostAsJsonAsync("/api/roadmaps", new { title = "Test" }, Ct))
        {
            await ProblemAssert.IsAsync(create, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var detail = await client.GetAsync($"/api/roadmaps/{id}", Ct))
        {
            await ProblemAssert.IsAsync(detail, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var rename = await client.PatchAsJsonAsync($"/api/roadmaps/{id}", new { title = "Test" }, Ct))
        {
            await ProblemAssert.IsAsync(rename, HttpStatusCode.Unauthorized, "unauthenticated");
        }
    }

    [Fact]
    public async Task Ten_lo_trinh_bien_do_dai_va_bat_buoc_o_tao_va_doi_ten()
    {
        // Đổi ngưỡng 200 (vd < 200 hoặc > 201) hoặc bỏ kiểm rỗng/khoảng trắng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var existingId = await SeedRoadmapAsync(user.Id, "Gốc", BaseTime);

        using (var emptyVi = await PostRoadmapAsync(token, "", acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(emptyVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Tên lộ trình không được để trống.", Assert.Single(body.GetProperty("errors").GetProperty("title").EnumerateArray()).GetString());
        }

        using (var emptyEn = await PostRoadmapAsync(token, "", acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(emptyEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Roadmap title is required.", Assert.Single(body.GetProperty("errors").GetProperty("title").EnumerateArray()).GetString());
        }

        foreach (var bad in new string?[] { null, "", "   ", "\t\n" })
        {
            using (var createBad = await PostRoadmapAsync(token, bad))
            {
                var body = await ProblemAssert.IsAsync(createBad, HttpStatusCode.BadRequest, "validation_failed");
                Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
            }

            using (var patchBad = await PatchRoadmapAsync(token, existingId, bad))
            {
                var body = await ProblemAssert.IsAsync(patchBad, HttpStatusCode.BadRequest, "validation_failed");
                Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
            }
        }

        var len201 = new string('a', 201);
        using (var createTooLong = await PostRoadmapAsync(token, len201, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(createTooLong, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Tên tối đa 200 ký tự.", body.GetProperty("errors").GetProperty("title").EnumerateArray().Select(x => x.GetString()));
        }

        using (var patchTooLong = await PatchRoadmapAsync(token, existingId, len201, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(patchTooLong, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Title must be at most 200 characters.", body.GetProperty("errors").GetProperty("title").EnumerateArray().Select(x => x.GetString()));
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.Roadmaps.AsNoTracking().CountAsync(r => r.UserId == user.Id, Ct));
            var still = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == existingId, Ct);
            Assert.Equal("Gốc", still.Title);
        }

        foreach (var valid in new[] { "A", new string('b', 199), new string('c', 200) })
        {
            Guid createdId;
            using (var createOk = await PostRoadmapAsync(token, valid))
            {
                Assert.Equal(HttpStatusCode.Created, createOk.StatusCode);
                var body = await createOk.Content.ReadFromJsonAsync<JsonElement>(Ct);
                createdId = body.GetProperty("id").GetGuid();
                Assert.Equal(valid, body.GetProperty("title").GetString());
            }

            using (var patchOk = await PatchRoadmapAsync(token, existingId, valid))
            {
                Assert.Equal(HttpStatusCode.OK, patchOk.StatusCode);
                var body = await patchOk.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(valid, body.GetProperty("title").GetString());
            }

            await using var db = database.CreateContext();
            Assert.Equal(valid, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == createdId, Ct)).Title);
            Assert.Equal(valid, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == existingId, Ct)).Title);
        }
    }

    [Fact]
    public async Task Ten_lo_trinh_chua_NUL_va_khoang_trang_dau_cuoi_duoc_lam_sach()
    {
        // Đổi bỏ lọc byte \0 hoặc bỏ Trim thì Postgres báo lỗi 22021 (500) hoặc lưu khoảng trắng thừa và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        using (var onlyNul = await PostRoadmapAsync(token, "\0"))
        {
            var body = await ProblemAssert.IsAsync(onlyNul, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
        }

        using (var spaceAndNul = await PostRoadmapAsync(token, "  \0  "))
        {
            var body = await ProblemAssert.IsAsync(spaceAndNul, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
        }

        Guid id;
        using (var created = await PostRoadmapAsync(token, "  Fullstack\0 .NET  "))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var body = await created.Content.ReadFromJsonAsync<JsonElement>(Ct);
            id = body.GetProperty("id").GetGuid();
            Assert.Equal("Fullstack .NET", body.GetProperty("title").GetString());
        }

        using (var renamed = await PatchRoadmapAsync(token, id, "  Backend\0 GO  "))
        {
            Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
            var body = await renamed.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Backend GO", body.GetProperty("title").GetString());
        }

        await using var db = database.CreateContext();
        var stored = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == id, Ct);
        Assert.Equal("Backend GO", stored.Title);
    }

    private static void AssertSameProblemExceptTraceId(JsonElement expected, JsonElement actual)
    {
        Assert.Equal(expected.GetProperty("status").GetInt32(), actual.GetProperty("status").GetInt32());
        Assert.Equal(expected.GetProperty("code").GetString(), actual.GetProperty("code").GetString());
        Assert.Equal(expected.GetProperty("title").GetString(), actual.GetProperty("title").GetString());
        Assert.Equal(expected.GetProperty("detail").GetString(), actual.GetProperty("detail").GetString());
    }

    private static async Task<bool> WaitForRoadmapLockAsync(string connectionString, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            await using var cmd = new NpgsqlCommand(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%roadmaps%')",
                conn);
            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "RoadmapTest/1.0", IPAddress.Parse("10.9.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<Guid> CreateRoadmapAndGetIdAsync(string token, string title)
    {
        using var res = await PostRoadmapAsync(token, title);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
    }

    private async Task<HttpResponseMessage> ListRoadmapsAsync(string token)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.9.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.GetAsync("/api/roadmaps", Ct);
    }

    private async Task<HttpResponseMessage> PostRoadmapAsync(string token, string? title, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.9.8.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync("/api/roadmaps", new { title }, Ct);
    }

    private async Task<HttpResponseMessage> GetRoadmapAsync(string token, Guid id, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.9.8.3");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.GetAsync($"/api/roadmaps/{id}", Ct);
    }

    private async Task<HttpResponseMessage> PatchRoadmapAsync(string token, Guid id, string? title, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.9.8.4");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PatchAsJsonAsync($"/api/roadmaps/{id}", new { title }, Ct);
    }

    private async Task<Guid> SeedRoadmapAsync(
        Guid userId, string title, DateTimeOffset time, int structureVersion = 0, DateTimeOffset? deletedAt = null)
    {
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = title,
            StructureVersion = structureVersion,
            DeletedAt = deletedAt,
            CreatedAt = time,
            UpdatedAt = time,
        };
        await using var db = database.CreateContext();
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);
        return roadmap.Id;
    }

    private async Task SeedRoadmapWithIdAsync(Guid id, Guid userId, string title, DateTimeOffset time)
    {
        await using var db = database.CreateContext();
        db.Roadmaps.Add(new Roadmap
        {
            Id = id,
            UserId = userId,
            Title = title,
            CreatedAt = time,
            UpdatedAt = time,
        });
        await db.SaveChangesAsync(Ct);
    }

    private async Task<Guid> SeedWeekAsync(Guid userId, Guid roadmapId, int position, string? name, int rowVersion = 0, DateTimeOffset? deletedAt = null)
    {
        var week = new Week
        {
            UserId = userId,
            RoadmapId = roadmapId,
            Position = position,
            Name = name,
            RowVersion = rowVersion,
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
        Guid userId, Guid roadmapId, Guid weekId, int position, string title, ItemStatus status, int rowVersion = 0, DateTimeOffset? deletedAt = null)
    {
        var item = new Item
        {
            UserId = userId,
            RoadmapId = roadmapId,
            WeekId = weekId,
            Position = position,
            Title = title,
            Status = status,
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

    private async Task SeedNoteAsync(Guid userId, Guid itemId, string title, DateTimeOffset? deletedAt = null)
    {
        await using var db = database.CreateContext();
        db.Notes.Add(new Note
        {
            UserId = userId,
            ItemId = itemId,
            Title = title,
            ContentMd = "Nội dung",
            DeletedAt = deletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        });
        await db.SaveChangesAsync(Ct);
    }

    private async Task SeedErrorLogAsync(Guid userId, Guid itemId, string symptom, DateTimeOffset? deletedAt = null)
    {
        await using var db = database.CreateContext();
        db.ErrorLogs.Add(new ErrorLog
        {
            UserId = userId,
            ItemId = itemId,
            Symptom = symptom,
            DeletedAt = deletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        });
        await db.SaveChangesAsync(Ct);
    }

    private async Task<Guid> SeedRoadmapWithItemsAsync(Guid userId, string title, int weekCount, int itemsPerWeek)
    {
        var roadmapId = await SeedRoadmapAsync(userId, title, BaseTime);
        for (var w = 1; w <= weekCount; w++)
        {
            var weekId = await SeedWeekAsync(userId, roadmapId, position: w, name: $"Tuần {w}");
            for (var i = 1; i <= itemsPerWeek; i++)
            {
                var status = i % 2 == 0 ? ItemStatus.Done : ItemStatus.Todo;
                var itemId = await SeedItemAsync(userId, roadmapId, weekId, position: i, $"Mục {w}.{i}", status);
                await SeedNoteAsync(userId, itemId, $"Ghi chú {w}.{i}");
                await SeedErrorLogAsync(userId, itemId, $"Lỗi {w}.{i}");
            }
        }

        return roadmapId;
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

    public sealed class RoadmapHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class SqlCountingInterceptor : DbCommandInterceptor
    {
        private int _count;

        public int Count => Volatile.Read(ref _count);

        public void Reset() => Interlocked.Exchange(ref _count, 0);

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (IsRoadmapQuery(command.CommandText))
            {
                Interlocked.Increment(ref _count);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        private static bool IsRoadmapQuery(string sql) =>
            sql.Contains("roadmaps", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("weeks", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("items", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("notes", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("error_logs", StringComparison.OrdinalIgnoreCase);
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
