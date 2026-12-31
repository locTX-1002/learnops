using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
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

namespace LearnOps.Api.Tests;

// FR-03, BR-19, BR-21, BR-44, NFR-02, NFR-07, TC-13, TC-94, TC-116, TC-188, TC-196, TC-197, TC-201.
public sealed class DashboardTests : IClassFixture<DashboardTests.DashboardHost>
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 3, 0, 0, TimeSpan.Zero); // 10:00 +07:00

    private readonly DatabaseFixture database;
    private readonly DashboardHost host;

    public DashboardTests(DashboardHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC13_Tuan_rong_tra_empty_percent_null_va_dem_loi_7_ngay()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-13", BaseTime);
        var week1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var week2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");
        var week3 = await SeedWeekAsync(user.Id, roadmapId, position: 3, name: null);
        await SeedItemAsync(user.Id, roadmapId, week1, position: 1, "Mục 1", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 1, "Mục 2", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 2, "Mục 3", ItemStatus.InProgress);

        await SeedErrorLogAsync(user.Id, itemId: null, "Lỗi 1", createdAt: BaseTime);
        await SeedErrorLogAsync(user.Id, itemId: null, "Lỗi 2", createdAt: BaseTime.AddDays(-6));
        await SeedErrorLogAsync(user.Id, itemId: null, "Lỗi 8 ngày trước", createdAt: BaseTime.AddDays(-8));

        using var res = await GetDashboardAsync(token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(2, body.GetProperty("errorLogsLast7Days").GetInt32());

        var roadmap = Assert.Single(body.GetProperty("roadmaps").EnumerateArray());
        Assert.Equal(roadmapId, roadmap.GetProperty("id").GetGuid());
        Assert.Equal(66, roadmap.GetProperty("percent").GetInt32());
        Assert.Equal(2, roadmap.GetProperty("doneCount").GetInt32());
        Assert.Equal(3, roadmap.GetProperty("totalCount").GetInt32());
        Assert.Equal(week2, roadmap.GetProperty("currentWeek").GetProperty("id").GetGuid());

        var weeks = roadmap.GetProperty("weeks");
        Assert.Equal(3, weeks.GetArrayLength());
        Assert.Equal(week3, weeks[2].GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, weeks[2].GetProperty("name").ValueKind);
        Assert.Equal("empty", weeks[2].GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, weeks[2].GetProperty("percent").ValueKind);
        Assert.Equal(0, weeks[2].GetProperty("doneCount").GetInt32());
        Assert.Equal(0, weeks[2].GetProperty("totalCount").GetInt32());
    }

    [Fact]
    public async Task TC94_Dem_loi_7_ngay_theo_created_at_bo_thung_rac_va_cua_nguoi_khac()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        // Lỗi tạo 6 ngày trước nhưng sửa hôm nay phải được đếm; lỗi 8 ngày trước sửa hôm nay thì không.
        await SeedErrorLogAsync(userA.Id, itemId: null, "Tạo 6 ngày trước", createdAt: BaseTime.AddDays(-6), updatedAt: BaseTime);
        await SeedErrorLogAsync(userA.Id, itemId: null, "Tạo 8 ngày trước", createdAt: BaseTime.AddDays(-8), updatedAt: BaseTime);
        await SeedErrorLogAsync(userA.Id, itemId: null, "Đã xóa hôm qua", createdAt: BaseTime.AddDays(-1), updatedAt: BaseTime, deletedAt: BaseTime);
        await SeedErrorLogAsync(userB.Id, itemId: null, "Của người B", createdAt: BaseTime, updatedAt: BaseTime);

        using var res = await GetDashboardAsync(tokenA);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(1, body.GetProperty("errorLogsLast7Days").GetInt32());
    }

    [Fact]
    public async Task TC188_Nhieu_lo_trinh_tuan_hien_tai_thung_rac_va_cach_ly_nguoi_dung()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var secretTitle = $"L1 Bí Mật {Guid.NewGuid():N}";

        var l1Id = await SeedRoadmapAsync(userA.Id, secretTitle, BaseTime.AddMinutes(30));
        var l1Week1 = await SeedWeekAsync(userA.Id, l1Id, position: 1, name: "Nền tảng");
        var l1Week2 = await SeedWeekAsync(userA.Id, l1Id, position: 2, name: "EF Core");
        var l1Week3 = await SeedWeekAsync(userA.Id, l1Id, position: 3, name: null);
        var l1TrashedWeek = await SeedWeekAsync(userA.Id, l1Id, position: 4, name: "Tuần đã xóa", deletedAt: BaseTime);

        await SeedItemAsync(userA.Id, l1Id, l1Week1, position: 1, "C# cơ bản", ItemStatus.Done);
        // Cố ý seed pos=2 trước pos=1 để kiểm thứ tự trả về theo position.
        var l1Item2 = await SeedItemAsync(userA.Id, l1Id, l1Week2, position: 2, "Quan hệ một-nhiều", ItemStatus.InProgress, rowVersion: 3);
        var l1Item1 = await SeedItemAsync(userA.Id, l1Id, l1Week2, position: 1, "Migration", ItemStatus.Done, rowVersion: 2);
        await SeedItemAsync(userA.Id, l1Id, l1Week2, position: 3, "Mục đã xóa", ItemStatus.Done, deletedAt: BaseTime);
        await SeedItemAsync(userA.Id, l1Id, l1TrashedWeek, position: 1, "Mục trong tuần đã xóa", ItemStatus.Done);

        await SeedNoteAsync(userA.Id, l1Item2, "Ghi chú 1");
        await SeedNoteAsync(userA.Id, l1Item2, "Ghi chú 2");
        await SeedNoteAsync(userA.Id, l1Item2, "Ghi chú đã xóa", deletedAt: BaseTime);
        await SeedNoteAsync(userB.Id, l1Item2, "Ghi chú của B");

        await SeedErrorLogAsync(userA.Id, l1Item2, "Lỗi của mục", createdAt: BaseTime);
        await SeedErrorLogAsync(userA.Id, l1Item2, "Lỗi đã xóa", createdAt: BaseTime, deletedAt: BaseTime);
        await SeedErrorLogAsync(userB.Id, l1Item2, "Lỗi của B", createdAt: BaseTime);

        var l2Id = await SeedRoadmapAsync(userA.Id, "L2 xong hết", BaseTime.AddMinutes(20));
        var l2Week1 = await SeedWeekAsync(userA.Id, l2Id, position: 1, name: "Tuần xong");
        await SeedItemAsync(userA.Id, l2Id, l2Week1, position: 1, "Xong 1", ItemStatus.Done);
        await SeedItemAsync(userA.Id, l2Id, l2Week1, position: 2, "Xong 2", ItemStatus.Done);

        var l3Id = await SeedRoadmapAsync(userA.Id, "L3 tuần rỗng", BaseTime.AddMinutes(10));
        await SeedWeekAsync(userA.Id, l3Id, position: 1, name: "Tuần rỗng");

        var l4Id = await SeedRoadmapAsync(userA.Id, "L4 không tuần", BaseTime);

        var lTrashedId = await SeedRoadmapAsync(userA.Id, "Lộ trình đã xóa", BaseTime.AddMinutes(40), deletedAt: BaseTime);
        var lTrashedWeek = await SeedWeekAsync(userA.Id, lTrashedId, position: 1, name: "Tuần còn");
        await SeedItemAsync(userA.Id, lTrashedId, lTrashedWeek, position: 1, "Mục còn", ItemStatus.Todo);

        var bRoadmapId = await SeedRoadmapAsync(userB.Id, "Của B", BaseTime.AddMinutes(50));
        var bWeek = await SeedWeekAsync(userB.Id, bRoadmapId, position: 1, name: "Tuần B");
        await SeedItemAsync(userB.Id, bRoadmapId, bWeek, position: 1, "Mục B", ItemStatus.Todo);

        var logsBefore = host.Logs.Lines.Count;
        using var res = await GetDashboardAsync(tokenA);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(1, body.GetProperty("errorLogsLast7Days").GetInt32());

        var roadmaps = body.GetProperty("roadmaps");
        Assert.Equal(4, roadmaps.GetArrayLength());

        var l1 = roadmaps[0];
        Assert.Equal(l1Id, l1.GetProperty("id").GetGuid());
        Assert.Equal(secretTitle, l1.GetProperty("title").GetString());
        Assert.Equal(66, l1.GetProperty("percent").GetInt32());
        Assert.Equal(2, l1.GetProperty("doneCount").GetInt32());
        Assert.Equal(3, l1.GetProperty("totalCount").GetInt32());

        var currentWeek = l1.GetProperty("currentWeek");
        Assert.Equal(l1Week2, currentWeek.GetProperty("id").GetGuid());
        Assert.Equal(2, currentWeek.GetProperty("position").GetInt32());
        Assert.Equal("EF Core", currentWeek.GetProperty("name").GetString());

        var currentItems = currentWeek.GetProperty("items");
        Assert.Equal(2, currentItems.GetArrayLength());
        Assert.Equal(l1Item1, currentItems[0].GetProperty("id").GetGuid());
        Assert.Equal("Migration", currentItems[0].GetProperty("title").GetString());
        Assert.Equal("done", currentItems[0].GetProperty("status").GetString());
        Assert.Equal(2, currentItems[0].GetProperty("version").GetInt32());
        Assert.Equal(0, currentItems[0].GetProperty("noteCount").GetInt32());
        Assert.Equal(0, currentItems[0].GetProperty("errorLogCount").GetInt32());

        Assert.Equal(l1Item2, currentItems[1].GetProperty("id").GetGuid());
        Assert.Equal("Quan hệ một-nhiều", currentItems[1].GetProperty("title").GetString());
        Assert.Equal("in_progress", currentItems[1].GetProperty("status").GetString());
        Assert.Equal(3, currentItems[1].GetProperty("version").GetInt32());
        Assert.Equal(2, currentItems[1].GetProperty("noteCount").GetInt32());
        Assert.Equal(1, currentItems[1].GetProperty("errorLogCount").GetInt32());

        var itemPropNames = currentItems[1].EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
        Assert.Equal(["errorLogCount", "id", "noteCount", "status", "title", "version"], itemPropNames);

        var l1Weeks = l1.GetProperty("weeks");
        Assert.Equal(3, l1Weeks.GetArrayLength());
        Assert.Equal(["done", "current", "empty"], l1Weeks.EnumerateArray().Select(w => w.GetProperty("state").GetString()).ToArray());
        Assert.Equal(100, l1Weeks[0].GetProperty("percent").GetInt32());
        Assert.Equal(50, l1Weeks[1].GetProperty("percent").GetInt32());
        Assert.Equal(JsonValueKind.Null, l1Weeks[2].GetProperty("percent").ValueKind);
        var weekPropNames = l1Weeks[0].EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
        Assert.Equal(["doneCount", "id", "name", "percent", "position", "state", "totalCount"], weekPropNames);

        var l2 = roadmaps[1];
        Assert.Equal(l2Id, l2.GetProperty("id").GetGuid());
        Assert.Equal(100, l2.GetProperty("percent").GetInt32());
        Assert.Equal(2, l2.GetProperty("doneCount").GetInt32());
        Assert.Equal(2, l2.GetProperty("totalCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, l2.GetProperty("currentWeek").ValueKind);
        Assert.Equal("done", l2.GetProperty("weeks")[0].GetProperty("state").GetString());

        var l3 = roadmaps[2];
        Assert.Equal(l3Id, l3.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, l3.GetProperty("percent").ValueKind);
        Assert.Equal(0, l3.GetProperty("doneCount").GetInt32());
        Assert.Equal(0, l3.GetProperty("totalCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, l3.GetProperty("currentWeek").ValueKind);
        Assert.Equal("empty", l3.GetProperty("weeks")[0].GetProperty("state").GetString());

        var l4 = roadmaps[3];
        Assert.Equal(l4Id, l4.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, l4.GetProperty("percent").ValueKind);
        Assert.Equal(0, l4.GetProperty("doneCount").GetInt32());
        Assert.Equal(0, l4.GetProperty("totalCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, l4.GetProperty("currentWeek").ValueKind);
        Assert.Equal(0, l4.GetProperty("weeks").GetArrayLength());

        // NFR-07: không ghi tên lộ trình vào log ứng dụng.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line => line.Contains(secretTitle, StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC197_Tuan_xong_het_dung_sau_tuan_hien_tai_van_tra_done()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-197", BaseTime);
        var week1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var week2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");
        var week3 = await SeedWeekAsync(user.Id, roadmapId, position: 3, name: "Tuần 3");
        await SeedWeekAsync(user.Id, roadmapId, position: 4, name: "Tuần 4");

        await SeedItemAsync(user.Id, roadmapId, week1, position: 1, "Xong", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week1, position: 2, "Chờ", ItemStatus.Todo);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 1, "Xong 1", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week2, position: 2, "Xong 2", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week3, position: 1, "Xong", ItemStatus.Done);
        await SeedItemAsync(user.Id, roadmapId, week3, position: 2, "Đang làm", ItemStatus.InProgress);

        using var res = await GetDashboardAsync(token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var roadmap = Assert.Single((await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("roadmaps").EnumerateArray());
        Assert.Equal(week1, roadmap.GetProperty("currentWeek").GetProperty("id").GetGuid());

        var weeks = roadmap.GetProperty("weeks");
        Assert.Equal(4, weeks.GetArrayLength());
        Assert.Equal(["current", "done", "todo", "empty"], weeks.EnumerateArray().Select(w => w.GetProperty("state").GetString()).ToArray());
        Assert.Equal(50, weeks[0].GetProperty("percent").GetInt32());
        Assert.Equal(100, weeks[1].GetProperty("percent").GetInt32());
        Assert.Equal(50, weeks[2].GetProperty("percent").GetInt32());
        Assert.Equal(JsonValueKind.Null, weeks[3].GetProperty("percent").ValueKind);
    }

    [Theory]
    [InlineData(0, 0, false, "empty")]
    [InlineData(0, 0, true, "empty")]
    [InlineData(3, 3, false, "done")]
    [InlineData(3, 3, true, "done")]
    [InlineData(0, 2, true, "current")]
    [InlineData(1, 2, true, "current")]
    [InlineData(0, 2, false, "todo")]
    [InlineData(1, 2, false, "todo")]
    public void TC197_Ham_thuan_xac_dinh_trang_thai_tuan(int doneCount, int totalCount, bool isCurrent, string expected)
    {
        Assert.Equal(expected, DashboardPolicy.DetermineWeekState(doneCount, totalCount, isCurrent));
    }

    [Fact]
    public async Task TC196_Moc_7_ngay_gio_Viet_Nam_bien_00_00_00_va_23_59_59_qua_nua_dem()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // 20/12/2026 00:00:00 +07:00 = 19/12/2026 17:00:00Z
        await SeedErrorLogAsync(user.Id, itemId: null, "Đúng biên 00:00:00", createdAt: new DateTimeOffset(2026, 12, 20, 0, 0, 0, VietnamOffset).ToUniversalTime());
        // 19/12/2026 23:59:59 +07:00 = 19/12/2026 16:59:59Z
        await SeedErrorLogAsync(user.Id, itemId: null, "Trước biên 1 giây", createdAt: new DateTimeOffset(2026, 12, 19, 23, 59, 59, VietnamOffset).ToUniversalTime());

        // (a) 26/12/2026 10:00:00 +07:00 -> 1 lỗi
        host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 26, 10, 0, 0, VietnamOffset).ToUniversalTime());
        using (var res = await GetDashboardAsync(token))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(1, (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("errorLogsLast7Days").GetInt32());
        }

        // (a2) 26/12/2026 23:59:59 +07:00 -> vẫn trong ngày 26/12 VN nên còn 1 lỗi; cấp token mới vì token cũ quá hạn 15 phút.
        host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 26, 23, 59, 59, VietnamOffset).ToUniversalTime());
        token = await CreateAccessTokenAsync(user.Id);
        using (var res = await GetDashboardAsync(token))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(1, (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("errorLogsLast7Days").GetInt32());
        }

        // (b) 27/12/2026 00:00:00 +07:00 (còn là 26/12 17:00Z) -> sang ngày mới VN nên còn 0 lỗi
        host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 27, 0, 0, 0, VietnamOffset).ToUniversalTime());
        using (var res = await GetDashboardAsync(token))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(0, (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("errorLogsLast7Days").GetInt32());
        }

        // (c) Qua nửa đêm UTC (27/12 00:00Z = 27/12 07:00 +07:00): biên mới là 21/12 00:00:00 +07:00
        await SeedErrorLogAsync(user.Id, itemId: null, "21/12 00:00:00", createdAt: new DateTimeOffset(2026, 12, 21, 0, 0, 0, VietnamOffset).ToUniversalTime());
        await SeedErrorLogAsync(user.Id, itemId: null, "20/12 23:59:59", createdAt: new DateTimeOffset(2026, 12, 20, 23, 59, 59, VietnamOffset).ToUniversalTime());
        host.Clock.SetUtcNow(new DateTimeOffset(2026, 12, 27, 0, 0, 0, TimeSpan.Zero));
        token = await CreateAccessTokenAsync(user.Id);
        using (var res = await GetDashboardAsync(token))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(1, (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("errorLogsLast7Days").GetInt32());
        }
    }

    [Theory]
    [InlineData("2026-12-26T03:00:00Z", "2026-12-19T17:00:00Z")]
    [InlineData("2026-12-26T16:59:59Z", "2026-12-19T17:00:00Z")]
    [InlineData("2026-12-26T17:00:00Z", "2026-12-20T17:00:00Z")]
    [InlineData("2026-12-26T23:59:59Z", "2026-12-20T17:00:00Z")]
    [InlineData("2026-12-27T00:00:00Z", "2026-12-20T17:00:00Z")]
    [InlineData("2027-01-03T03:00:00Z", "2026-12-27T17:00:00Z")]
    public void TC196_Ham_thuan_tinh_moc_7_ngay_gio_Viet_Nam_qua_nua_dem_UTC(string utcNowIso, string expectedStartIso)
    {
        var utcNow = DateTimeOffset.Parse(utcNowIso, System.Globalization.CultureInfo.InvariantCulture);
        var expected = DateTimeOffset.Parse(expectedStartIso, System.Globalization.CultureInfo.InvariantCulture);

        var actual = DashboardPolicy.GetErrorLogWindowStartUtc(utcNow);

        Assert.Equal(TimeSpan.Zero, actual.Offset);
        Assert.Equal(expected, actual);
    }

    [Fact]
    public async Task TC116_TC201_Chua_co_lo_trinh_tra_200_danh_sach_rong_van_dem_loi()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var userC = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenC = await CreateAccessTokenAsync(userC.Id);

        await SeedErrorLogAsync(userA.Id, itemId: null, "Lỗi 1", createdAt: BaseTime);
        await SeedErrorLogAsync(userA.Id, itemId: null, "Lỗi 2", createdAt: BaseTime.AddHours(-1));
        await SeedErrorLogAsync(userA.Id, itemId: null, "Lỗi đã xóa", createdAt: BaseTime, deletedAt: BaseTime);
        await SeedErrorLogAsync(userA.Id, itemId: null, "Lỗi 8 ngày trước", createdAt: BaseTime.AddDays(-8));

        await SeedRoadmapAsync(userB.Id, "Lộ trình B", BaseTime);
        await SeedErrorLogAsync(userB.Id, itemId: null, "Lỗi của B", createdAt: BaseTime);

        using (var resA = await GetDashboardAsync(tokenA))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var body = await resA.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(0, body.GetProperty("roadmaps").GetArrayLength());
            Assert.Equal(2, body.GetProperty("errorLogsLast7Days").GetInt32());
        }

        using (var resC = await GetDashboardAsync(tokenC))
        {
            Assert.Equal(HttpStatusCode.OK, resC.StatusCode);
            var body = await resC.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(0, body.GetProperty("roadmaps").GetArrayLength());
            Assert.Equal(0, body.GetProperty("errorLogsLast7Days").GetInt32());
        }
    }

    [Fact]
    public async Task TC13_TC94_TC188_TC197_So_cau_SQL_co_dinh_giua_1_va_20_lo_trinh()
    {
        var counter = new SqlCountingInterceptor();
        await using var customApi = CreateCustomHost(counter);

        var user1 = await database.AddUserAsync(Ct);
        var user20 = await database.AddUserAsync(Ct);
        var token1 = await CreateAccessTokenAsync(user1.Id);
        var token20 = await CreateAccessTokenAsync(user20.Id);

        await SeedRoadmapWithItemsAsync(user1.Id, "Lộ trình đơn", weekCount: 2, itemsPerWeek: 2);
        for (var i = 0; i < 20; i++)
        {
            await SeedRoadmapWithItemsAsync(user20.Id, $"Lộ trình {i}", weekCount: 2, itemsPerWeek: 2);
        }

        int sqlCount1;
        using (var c1 = customApi.CreateBffClient(clientIp: "10.12.0.1"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token1);
            counter.Reset();
            using var res = await c1.GetAsync("/api/dashboard", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("roadmaps").GetArrayLength());
            Assert.Equal(JsonValueKind.Object, body.GetProperty("roadmaps")[0].GetProperty("currentWeek").ValueKind);
            sqlCount1 = counter.Count;
        }

        int sqlCount20;
        using (var c20 = customApi.CreateBffClient(clientIp: "10.12.0.2"))
        {
            c20.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token20);
            counter.Reset();
            using var res = await c20.GetAsync("/api/dashboard", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(20, body.GetProperty("roadmaps").GetArrayLength());
            Assert.All(body.GetProperty("roadmaps").EnumerateArray(),
                r => Assert.Equal(JsonValueKind.Object, r.GetProperty("currentWeek").ValueKind));
            sqlCount20 = counter.Count;
        }

        Assert.True(sqlCount1 > 0, "Phải đếm được câu SQL truy vấn trang tổng quan.");
        Assert.Equal(7, sqlCount1);
        Assert.Equal(sqlCount1, sqlCount20);
    }

    [Fact]
    public async Task Dashboard_tra_chuoi_ngay_hoc_va_loc_dung_chu_so_huu_hanh_dong_hoc()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var userGrace = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenGrace = await CreateAccessTokenAsync(userGrace.Id);

        await using (var db = database.CreateContext())
        {
            ActivityLog Log(Guid userId, ActivityAction action, int daysAgo, int extraMinutes = 0) => new()
            {
                UserId = userId,
                EntityType = ActivityEntityType.Item,
                EntityId = Guid.CreateVersion7(),
                Action = action,
                OccurredAt = BaseTime.AddDays(-daysAgo).AddMinutes(extraMinutes),
            };

            db.ActivityLogs.AddRange(
                Log(userA.Id, ActivityAction.Created, 0),
                Log(userA.Id, ActivityAction.StatusChanged, 0, -10),
                Log(userA.Id, ActivityAction.Updated, 1),
                Log(userA.Id, ActivityAction.Moved, 2),
                // Hành động xóa và dữ liệu của userB không được nối chuỗi ngày 3.
                Log(userA.Id, ActivityAction.Deleted, 3),
                Log(userB.Id, ActivityAction.Created, 3),
                Log(userA.Id, ActivityAction.Created, 5),
                Log(userA.Id, ActivityAction.Updated, 6),
                Log(userA.Id, ActivityAction.StatusChanged, 7),
                Log(userA.Id, ActivityAction.Created, 8),
                // Người dùng chưa học hôm nay nhưng có học hôm qua và hôm kia -> giữ chuỗi 2 ngày.
                Log(userGrace.Id, ActivityAction.Created, 1),
                Log(userGrace.Id, ActivityAction.Updated, 2));
            await db.SaveChangesAsync(Ct);
        }

        using (var resA = await GetDashboardAsync(tokenA))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var activity = (await resA.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("studyActivity");
            Assert.Equal(3, activity.GetProperty("currentStreakDays").GetInt32());
            Assert.Equal(4, activity.GetProperty("longestStreakDays").GetInt32());
            Assert.Equal(7, activity.GetProperty("activeDaysLast84Days").GetInt32());
            Assert.Equal(6, activity.GetProperty("actionsLast7Days").GetInt32());
            Assert.Equal(7, activity.GetProperty("days").GetArrayLength());
        }

        using (var resGrace = await GetDashboardAsync(tokenGrace))
        {
            Assert.Equal(HttpStatusCode.OK, resGrace.StatusCode);
            var activity = (await resGrace.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("studyActivity");
            Assert.Equal(2, activity.GetProperty("currentStreakDays").GetInt32());
            Assert.Equal(2, activity.GetProperty("longestStreakDays").GetInt32());
            Assert.Equal(2, activity.GetProperty("activeDaysLast84Days").GetInt32());
        }
    }

    [Fact]
    public async Task Ngay_hoc_tinh_theo_gio_Viet_Nam_chu_khong_theo_UTC()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        ActivityLog Log(DateTimeOffset at) => new()
        {
            UserId = user.Id,
            EntityType = ActivityEntityType.Item,
            EntityId = Guid.CreateVersion7(),
            Action = ActivityAction.Created,
            OccurredAt = at,
        };

        // Cùng ngày 25 theo UTC, nhưng ở Việt Nam là 23:30 ngày 25 và 00:30 ngày 26.
        db.ActivityLogs.AddRange(
            Log(new DateTimeOffset(2026, 12, 25, 16, 30, 0, TimeSpan.Zero)),
            Log(new DateTimeOffset(2026, 12, 25, 17, 30, 0, TimeSpan.Zero)));
        await db.SaveChangesAsync(Ct);

        var summary = await new StudyActivityReader(db).GetSummaryAsync(user.Id, BaseTime, Ct);

        Assert.Equal(["2026-12-25", "2026-12-26"], summary.Days.Select(d => d.Date));
        Assert.Equal(2, summary.CurrentStreakDays);
    }

    [Fact]
    public async Task Ngay_chi_on_the_van_tinh_vao_chuoi_ngay_hoc()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        ActivityLog Log(DateTimeOffset at, ActivityEntityType entity, ActivityAction action) => new()
        {
            UserId = user.Id,
            EntityType = entity,
            EntityId = Guid.CreateVersion7(),
            Action = action,
            OccurredAt = at,
        };
        db.ActivityLogs.AddRange(
            Log(BaseTime.AddDays(-2), ActivityEntityType.Item, ActivityAction.StatusChanged),
            Log(BaseTime.AddDays(-1), ActivityEntityType.ReviewCard, ActivityAction.ReviewCompleted),
            Log(BaseTime.AddMinutes(-1), ActivityEntityType.ReviewCard, ActivityAction.ReviewCompleted));
        await db.SaveChangesAsync(Ct);

        var summary = await new StudyActivityReader(db).GetSummaryAsync(user.Id, BaseTime, Ct);

        Assert.Equal(3, summary.CurrentStreakDays);
        Assert.Equal(3, summary.ActionsLast7Days);
    }

    [Fact]
    public async Task Thieu_Bearer_tra_401_unauthenticated()
    {
        using (var client = host.Api.CreateBffClient(clientIp: "10.12.1.1"))
        {
            using var noAuth = await client.GetAsync("/api/dashboard", Ct);
            await ProblemAssert.IsAsync(noAuth, HttpStatusCode.Unauthorized, "unauthenticated");

            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "khong-hop-le");
            using var badAuth = await client.GetAsync("/api/dashboard", Ct);
            await ProblemAssert.IsAsync(badAuth, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var noKeyClient = host.Api.CreateClient())
        {
            using var noKey = await noKeyClient.GetAsync("/api/dashboard", Ct);
            await ProblemAssert.IsAsync(noKey, HttpStatusCode.Unauthorized, "internal_key_invalid");
        }
    }

    [Fact]
    public async Task Xep_thu_tu_lo_trinh_updated_at_giam_dan_trung_gio_xep_id_giam_dan_va_tuan_theo_position()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var olderId = await SeedRoadmapAsync(user.Id, "Cũ nhất", BaseTime);
        var tieId1 = Guid.Parse("01900000-0000-7000-8000-000000001001");
        var tieId2 = Guid.Parse("01900000-0000-7000-8000-000000001002");
        await SeedRoadmapWithIdAsync(tieId1, user.Id, "Cùng giờ 1", BaseTime.AddMinutes(10));
        await SeedRoadmapWithIdAsync(tieId2, user.Id, "Cùng giờ 2", BaseTime.AddMinutes(10));

        // Cố ý thêm tuần theo thứ tự 3, 1, 2 để kiểm tra sắp xếp theo position và chọn tuần hiện tại.
        var w3 = await SeedWeekAsync(user.Id, tieId2, position: 3, name: "Tuần 3");
        var w1 = await SeedWeekAsync(user.Id, tieId2, position: 1, name: "Tuần 1");
        await SeedWeekAsync(user.Id, tieId2, position: 2, name: "Tuần 2");
        await SeedItemAsync(user.Id, tieId2, w3, position: 1, "Mục tuần 3", ItemStatus.Todo);
        await SeedItemAsync(user.Id, tieId2, w1, position: 1, "Mục tuần 1", ItemStatus.Todo);

        using var res = await GetDashboardAsync(token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var roadmaps = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("roadmaps");
        Assert.Equal([tieId2, tieId1, olderId], roadmaps.EnumerateArray().Select(r => r.GetProperty("id").GetGuid()).ToArray());

        var weeks = roadmaps[0].GetProperty("weeks");
        Assert.Equal([1, 2, 3], weeks.EnumerateArray().Select(w => w.GetProperty("position").GetInt32()).ToArray());
        Assert.Equal(w1, roadmaps[0].GetProperty("currentWeek").GetProperty("id").GetGuid());
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "DashboardTest/1.0", IPAddress.Parse("10.12.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> GetDashboardAsync(string token)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.GetAsync("/api/dashboard", Ct);
    }

    private async Task<Guid> SeedRoadmapAsync(Guid userId, string title, DateTimeOffset time, DateTimeOffset? deletedAt = null)
    {
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = title,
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

    private async Task<Guid> SeedWeekAsync(Guid userId, Guid roadmapId, int position, string? name, DateTimeOffset? deletedAt = null)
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

    private async Task SeedErrorLogAsync(
        Guid userId, Guid? itemId, string symptom, DateTimeOffset createdAt, DateTimeOffset? updatedAt = null, DateTimeOffset? deletedAt = null)
    {
        await using var db = database.CreateContext();
        db.ErrorLogs.Add(new ErrorLog
        {
            UserId = userId,
            ItemId = itemId,
            Symptom = symptom,
            DeletedAt = deletedAt,
            CreatedAt = createdAt,
            UpdatedAt = updatedAt ?? createdAt,
        });
        await db.SaveChangesAsync(Ct);
    }

    private async Task SeedRoadmapWithItemsAsync(Guid userId, string title, int weekCount, int itemsPerWeek)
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
                await SeedErrorLogAsync(userId, itemId, $"Lỗi {w}.{i}", createdAt: BaseTime);
            }
        }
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

    public sealed class DashboardHost(DatabaseFixture database) : IAsyncLifetime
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
            if (IsDashboardQuery(command.CommandText))
            {
                Interlocked.Increment(ref _count);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<object>> ScalarExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<object> result, CancellationToken cancellationToken = default)
        {
            if (IsDashboardQuery(command.CommandText))
            {
                Interlocked.Increment(ref _count);
            }

            return base.ScalarExecutingAsync(command, eventData, result, cancellationToken);
        }

        private static bool IsDashboardQuery(string sql) =>
            sql.Contains("roadmaps", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("weeks", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("items", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("notes", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("error_logs", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("activity_logs", StringComparison.OrdinalIgnoreCase);
    }
}
