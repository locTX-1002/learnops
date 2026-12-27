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

// FR-14, BR-19, BR-21, BR-23, BR-27, NFR-02, NFR-07, TC-20, TC-81b, TC-98, TC-168, TC-169, TC-171, TC-177.
public sealed class WeekTests : IClassFixture<WeekTests.WeekHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly WeekHost host;

    public WeekTests(WeekHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC168_Chen_tuan_giua_cuoi_va_du_lieu_sai_tra_400()
    {
        // Đổi đánh số lại có tăng row_version, sai biên position/name/structureVersion hoặc sai thứ tự kiểm 404/409/400 thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var tokenB = await CreateAccessTokenAsync(userB.Id);

        var roadmapId = await SeedRoadmapAsync(userA.Id, "TC-168", BaseTime, structureVersion: 5);
        var w1 = await SeedWeekAsync(userA.Id, roadmapId, position: 1, name: "Nền tảng", rowVersion: 2);
        var w2 = await SeedWeekAsync(userA.Id, roadmapId, position: 2, name: "Docker", rowVersion: 4);
        var w3 = await SeedWeekAsync(userA.Id, roadmapId, position: 3, name: "CI/CD", rowVersion: 7);
        var trashed = await SeedWeekAsync(userA.Id, roadmapId, position: 2, name: "Đã xóa", rowVersion: 9, deletedAt: BaseTime);

        var secretName = $"Tuần Chèn {Guid.NewGuid():N}";
        var logsBefore = host.Logs.Lines.Count;

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        Guid insertedId;
        using (var res = await PostWeekAsync(tokenA, roadmapId, new { name = secretName, position = 2, structureVersion = 5 }))
        {
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            insertedId = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/weeks/{insertedId}", res.Headers.Location?.OriginalString);
            Assert.Equal(2, body.GetProperty("position").GetInt32());
            Assert.Equal(secretName, body.GetProperty("name").GetString());
            Assert.Equal(0, body.GetProperty("version").GetInt32());
            Assert.Equal(6, body.GetProperty("structureVersion").GetInt32());
        }

        // Kiểm trạng thái DB: tuần 2 cũ ("Docker") thành 3, tuần 3 cũ thành 4, row_version giữ nguyên.
        await using (var db = database.CreateContext())
        {
            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
            Assert.Equal(6, roadmap.StructureVersion);
            Assert.Equal(BaseTime.AddMinutes(1), roadmap.UpdatedAt);

            var weeks = await db.Weeks.AsNoTracking().Where(w => w.RoadmapId == roadmapId).OrderBy(w => w.Position).ToListAsync(Ct);
            Assert.Equal(4, weeks.Count);
            Assert.Equal((w1, 1, "Nền tảng", 2), (weeks[0].Id, weeks[0].Position, weeks[0].Name, weeks[0].RowVersion));
            Assert.Equal((insertedId, 2, secretName, 0), (weeks[1].Id, weeks[1].Position, weeks[1].Name, weeks[1].RowVersion));
            Assert.Equal((w2, 3, "Docker", 4), (weeks[2].Id, weeks[2].Position, weeks[2].Name, weeks[2].RowVersion));
            Assert.Equal((w3, 4, "CI/CD", 7), (weeks[3].Id, weeks[3].Position, weeks[3].Name, weeks[3].RowVersion));

            var trashedAfter = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == trashed, Ct);
            Assert.Equal(2, trashedAfter.Position);
            Assert.Equal(9, trashedAfter.RowVersion);

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == insertedId, Ct);
            Assert.Equal(userA.Id, log.UserId);
            Assert.Equal(roadmapId, log.RoadmapId);
            Assert.Equal(ActivityEntityType.Week, log.EntityType);
            Assert.Equal(ActivityAction.Created, log.Action);
            Assert.Null(log.Before);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal(2, afterDoc.RootElement.GetProperty("position").GetInt32());
            Assert.Equal(secretName, afterDoc.RootElement.GetProperty("name").GetString());
            Assert.Equal(BaseTime.AddMinutes(1), log.OccurredAt);
        }

        // NFR-07: không ghi tên tuần vào log ứng dụng.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line => line.Contains(secretName, StringComparison.Ordinal));

        // Bỏ trống position -> thêm cuối (5); tên rỗng -> lưu null.
        using (var appendRes = await PostWeekAsync(tokenA, roadmapId, new { name = "", structureVersion = 6 }))
        {
            Assert.Equal(HttpStatusCode.Created, appendRes.StatusCode);
            var body = await appendRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(5, body.GetProperty("position").GetInt32());
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
            Assert.Equal(7, body.GetProperty("structureVersion").GetInt32());
        }

        // Vị trí 1 (đầu) và tên đúng 100 ký tự.
        var name100 = new string('a', 100);
        using (var headRes = await PostWeekAsync(tokenA, roadmapId, new { name = name100, position = 1, structureVersion = 7 }))
        {
            Assert.Equal(HttpStatusCode.Created, headRes.StatusCode);
            var body = await headRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("position").GetInt32());
            Assert.Equal(name100, body.GetProperty("name").GetString());
            Assert.Equal(8, body.GetProperty("structureVersion").GetInt32());
        }

        // Vị trí số tuần + 1 (cuối tường minh: 6 + 1 = 7) và tên chỉ khoảng trắng -> lưu null.
        using (var tailRes = await PostWeekAsync(tokenA, roadmapId, new { name = "   ", position = 7, structureVersion = 8 }))
        {
            Assert.Equal(HttpStatusCode.Created, tailRes.StatusCode);
            var body = await tailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(7, body.GetProperty("position").GetInt32());
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
            Assert.Equal(9, body.GetProperty("structureVersion").GetInt32());
        }

        // structureVersion = 0 hợp lệ trên lộ trình mới.
        var freshRoadmapId = await SeedRoadmapAsync(userA.Id, "Mới", BaseTime, structureVersion: 0);
        using (var zeroVerRes = await PostWeekAsync(tokenA, freshRoadmapId, new { name = (string?)null, structureVersion = 0 }))
        {
            Assert.Equal(HttpStatusCode.Created, zeroVerRes.StatusCode);
            var body = await zeroVerRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("position").GetInt32());
            Assert.Equal(1, body.GetProperty("structureVersion").GetInt32());
        }

        // Dữ liệu sai -> 400 validation_failed, DB không đổi.
        using (var pos0 = await PostWeekAsync(tokenA, roadmapId, new { name = "Sai", position = 0, structureVersion = 9 }))
        {
            var body = await ProblemAssert.IsAsync(pos0, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("position", out _));
        }

        using (var posNeg = await PostWeekAsync(tokenA, roadmapId, new { name = "Sai", position = -1, structureVersion = 9 }))
        {
            var body = await ProblemAssert.IsAsync(posNeg, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("position", out _));
        }

        using (var posTooBig = await PostWeekAsync(tokenA, roadmapId, new { name = "Sai", position = 9, structureVersion = 9 }))
        {
            var body = await ProblemAssert.IsAsync(posTooBig, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("position", out _));
        }

        var name101 = new string('b', 101);
        using (var tooLongVi = await PostWeekAsync(tokenA, roadmapId, new { name = name101, structureVersion = 9 }, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(tooLongVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Tên tuần tối đa 100 ký tự.", body.GetProperty("errors").GetProperty("name").EnumerateArray().Select(x => x.GetString()));
        }

        using (var tooLongEn = await PostWeekAsync(tokenA, roadmapId, new { name = name101, structureVersion = 9 }, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(tooLongEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Contains("Week name must be at most 100 characters.", body.GetProperty("errors").GetProperty("name").EnumerateArray().Select(x => x.GetString()));
        }

        using (var missingVer = await PostWeekJsonAsync(tokenA, roadmapId, "{\"name\":\"Thiếu\"}"))
        {
            var body = await ProblemAssert.IsAsync(missingVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("structureVersion", out _));
        }

        using (var negVer = await PostWeekAsync(tokenA, roadmapId, new { name = "Âm", structureVersion = -1 }))
        {
            var body = await ProblemAssert.IsAsync(negVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("structureVersion", out _));
        }

        // Thứ tự kiểm: vị trí ngoài khoảng trên lộ trình người khác -> 404; structureVersion cũ -> 409 (không phải 400).
        using (var otherPos9 = await PostWeekAsync(tokenB, roadmapId, new { name = "B chèn", position = 9, structureVersion = 9 }))
        {
            await ProblemAssert.IsAsync(otherPos9, HttpStatusCode.NotFound, "not_found");
        }

        using (var stalePos9 = await PostWeekAsync(tokenA, roadmapId, new { name = "Cũ", position = 9, structureVersion = 1 }))
        {
            var body = await ProblemAssert.IsAsync(stalePos9, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(9, body.GetProperty("currentVersion").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
            Assert.Equal(9, roadmap.StructureVersion);
            Assert.Equal(7, await db.Weeks.AsNoTracking().CountAsync(w => w.RoadmapId == roadmapId, Ct));
        }
    }

    [Fact]
    public async Task TC20_TC81b_Them_va_doi_ten_tuan_xung_dot_phien_ban_tra_409_kem_currentVersion()
    {
        // Đổi bỏ kiểm structure_version/row_version hoặc không trả currentVersion trong 409 thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Xung đột", BaseTime, structureVersion: 3);
        var w1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1", rowVersion: 2);
        var w2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2", rowVersion: 5);

        // Thêm tuần với structureVersion cũ -> 409 kèm currentVersion = 3.
        using (var addStaleVi = await PostWeekAsync(token, roadmapId, new { name = "Mới", structureVersion = 2 }, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(addStaleVi, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(3, body.GetProperty("currentVersion").GetInt32());
            Assert.Equal("Dữ liệu vừa thay đổi ở nơi khác", body.GetProperty("title").GetString());
        }

        using (var addStaleEn = await PostWeekAsync(token, roadmapId, new { name = "Mới", structureVersion = 2 }, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(addStaleEn, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(3, body.GetProperty("currentVersion").GetInt32());
            Assert.Equal("Data was changed elsewhere", body.GetProperty("title").GetString());
        }

        // Hai tab cùng đổi tên một tuần: tab 1 thắng, tab 2 nhận 409.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var tab1 = await PatchWeekAsync(token, w1, new { name = "Tab 1", version = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, tab1.StatusCode);
            var body = await tab1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(w1, body.GetProperty("id").GetGuid());
            Assert.Equal("Tab 1", body.GetProperty("name").GetString());
            Assert.Equal(3, body.GetProperty("version").GetInt32());
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        using (var tab2 = await PatchWeekAsync(token, w1, new { name = "Tab 2", version = 2 }))
        {
            var body = await ProblemAssert.IsAsync(tab2, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(3, body.GetProperty("currentVersion").GetInt32());
        }

        // Đổi tên tuần khác trong cùng lộ trình không xung đột.
        using (var otherWeek = await PatchWeekAsync(token, w2, new { name = "Tuần 2 mới", version = 5 }))
        {
            Assert.Equal(HttpStatusCode.OK, otherWeek.StatusCode);
            var body = await otherWeek.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(6, body.GetProperty("version").GetInt32());
        }

        await using var db = database.CreateContext();
        Assert.Equal(2, await db.Weeks.AsNoTracking().CountAsync(w => w.RoadmapId == roadmapId, Ct));
        var storedW1 = await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w1, Ct);
        Assert.Equal("Tab 1", storedW1.Name);
        Assert.Equal(3, storedW1.RowVersion);
        var storedW2 = await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w2, Ct);
        Assert.Equal("Tuần 2 mới", storedW2.Name);
        Assert.Equal(6, storedW2.RowVersion);
        Assert.Equal(3, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).StructureVersion);

        // Kiểm nội dung nhật ký đổi tên tuần: đúng Before/After và RoadmapId.
        var w1Log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == w1, Ct);
        Assert.Equal(user.Id, w1Log.UserId);
        Assert.Equal(roadmapId, w1Log.RoadmapId);
        Assert.Equal(ActivityEntityType.Week, w1Log.EntityType);
        Assert.Equal(ActivityAction.Updated, w1Log.Action);
        Assert.Equal(BaseTime.AddMinutes(2), w1Log.OccurredAt);
        using var beforeDoc = JsonDocument.Parse(w1Log.Before!);
        using var afterDoc = JsonDocument.Parse(w1Log.After!);
        Assert.Equal("Tuần 1", beforeDoc.RootElement.GetProperty("name").GetString());
        Assert.Equal("Tab 1", afterDoc.RootElement.GetProperty("name").GetString());
    }

    [Fact]
    public async Task TC171c_Doi_ten_tuan_khong_doi_gi_tra_200_khong_ghi_gi_ke_ca_version_cu()
    {
        // Đổi bỏ nhánh không đổi gì hoặc kiểm version trước khi so bằng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Không đổi", BaseTime);
        var wNamed = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "EF Core", rowVersion: 4);
        var wNull = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: null, rowVersion: 0);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(5));
        foreach (var sameName in new[] { "EF Core", "  EF Core  ", "EF\0 Core" })
        {
            // Gửi version cũ (1 < 4) vẫn phải 200 kèm current version = 4 và không ghi DB.
            using var res = await PatchWeekAsync(token, wNamed, new { name = sameName, version = 1 });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("EF Core", body.GetProperty("name").GetString());
            Assert.Equal(4, body.GetProperty("version").GetInt32());
        }

        foreach (var sameNull in new string?[] { null, "", "   ", "\0" })
        {
            using var res = await PatchWeekAsync(token, wNull, new { name = sameNull, version = 0 });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
            Assert.Equal(0, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(BaseTime, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).UpdatedAt);
            Assert.Equal(4, (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == wNamed, Ct)).RowVersion);
            Assert.Equal(0, (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == wNull, Ct)).RowVersion);
            Assert.False(await db.ActivityLogs.AsNoTracking().AnyAsync(l => l.RoadmapId == roadmapId, Ct));
        }

        // Kiểm biên đổi tên: 100 ký tự OK, rỗng xóa về null, version = 0 OK; 101 / thiếu / âm -> 400.
        var name100 = new string('z', 100);
        using (var ok100 = await PatchWeekAsync(token, wNull, new { name = name100, version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, ok100.StatusCode);
            var body = await ok100.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(name100, body.GetProperty("name").GetString());
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        using (var clearToNull = await PatchWeekAsync(token, wNull, new { name = "", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, clearToNull.StatusCode);
            var body = await clearToNull.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        using (var tooLong = await PatchWeekAsync(token, wNull, new { name = new string('x', 101), version = 2 }))
        {
            var body = await ProblemAssert.IsAsync(tooLong, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("name", out _));
        }

        using (var missingVer = await PatchWeekJsonAsync(token, wNull, "{\"name\":\"A\"}"))
        {
            var body = await ProblemAssert.IsAsync(missingVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("version", out _));
        }

        // Thiếu hẳn name khác name null: phải 400 để lỗi ở giao diện không xóa mất tên tuần (TC-171d).
        using (var missingName = await PatchWeekJsonAsync(token, wNamed, "{\"version\":4}"))
        {
            var body = await ProblemAssert.IsAsync(missingName, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("name", out _));
        }

        await using (var db = database.CreateContext())
        {
            var kept = await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == wNamed, Ct);
            Assert.Equal("EF Core", kept.Name);
            Assert.Equal(4, kept.RowVersion);
        }

        using (var explicitNull = await PatchWeekJsonAsync(token, wNamed, "{\"name\":null,\"version\":4}"))
        {
            Assert.Equal(HttpStatusCode.OK, explicitNull.StatusCode);
            var body = await explicitNull.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
            Assert.Equal(5, body.GetProperty("version").GetInt32());
        }

        using (var negVer = await PatchWeekAsync(token, wNull, new { name = "A", version = -1 }))
        {
            var body = await ProblemAssert.IsAsync(negVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("version", out _));
        }
    }

    [Fact]
    public async Task TC177_Ten_tuan_chua_NUL_va_khoang_trang_duoc_lam_sach()
    {
        // Đổi bỏ lọc byte \0 hoặc bỏ Trim ở tên tuần thì Postgres lỗi 22021 (500) hoặc lưu ký tự thừa và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "NUL test", BaseTime);

        Guid w1;
        using (var res = await PostWeekAsync(token, roadmapId, new { name = "  Docker\0  ", structureVersion = 0 }))
        {
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            w1 = body.GetProperty("id").GetGuid();
            Assert.Equal("Docker", body.GetProperty("name").GetString());
        }

        Guid w2;
        using (var res = await PostWeekAsync(token, roadmapId, new { name = "  \0  ", structureVersion = 1 }))
        {
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            w2 = body.GetProperty("id").GetGuid();
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
        }

        var len100PlusNul = new string('k', 100) + "\0";
        using (var res = await PatchWeekAsync(token, w1, new { name = len100PlusNul, version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(new string('k', 100), body.GetProperty("name").GetString());
        }

        using (var res = await PatchWeekAsync(token, w1, new { name = "\0", version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("name").ValueKind);
        }

        await using var db = database.CreateContext();
        Assert.Null((await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w1, Ct)).Name);
        Assert.Null((await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w2, Ct)).Name);
    }

    [Fact]
    public async Task TC98_Tuan_cua_nguoi_khac_trong_thung_rac_khong_ton_tai_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id hoặc bỏ lọc deleted_at (cả trên roadmaps lẫn weeks) thì lộ tồn tại hoặc sửa được dữ liệu và đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var trashedRoadmap = await SeedRoadmapAsync(userA.Id, "R xóa", BaseTime, deletedAt: BaseTime);
        var liveWeekInTrashedRoadmap = await SeedWeekAsync(userA.Id, trashedRoadmap, position: 1, name: "Trong R xóa");
        var liveRoadmapA = await SeedRoadmapAsync(userA.Id, "R sống", BaseTime);
        var trashedWeek = await SeedWeekAsync(userA.Id, liveRoadmapA, position: 1, name: "W xóa", deletedAt: BaseTime);
        var otherRoadmap = await SeedRoadmapAsync(userB.Id, "R của B", BaseTime);
        var otherWeek = await SeedWeekAsync(userB.Id, otherRoadmap, position: 1, name: "W của B");

        JsonElement p1, p2, p3;
        using (var r = await PostWeekAsync(tokenA, missingId, new { name = "X", structureVersion = 0 }))
        {
            p1 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PostWeekAsync(tokenA, trashedRoadmap, new { name = "X", structureVersion = 0 }))
        {
            p2 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PostWeekAsync(tokenA, otherRoadmap, new { name = "X", structureVersion = 0 }))
        {
            p3 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(p1, p2);
        AssertSameProblemExceptTraceId(p1, p3);

        JsonElement u1, u2, u3, u4;
        using (var r = await PatchWeekAsync(tokenA, missingId, new { name = "Mới", version = 0 }))
        {
            u1 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchWeekAsync(tokenA, trashedWeek, new { name = "Mới", version = 0 }))
        {
            u2 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchWeekAsync(tokenA, otherWeek, new { name = "Mới", version = 0 }))
        {
            u3 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        using (var r = await PatchWeekAsync(tokenA, liveWeekInTrashedRoadmap, new { name = "Mới", version = 0 }))
        {
            u4 = await ProblemAssert.IsAsync(r, HttpStatusCode.NotFound, "not_found");
        }

        AssertSameProblemExceptTraceId(u1, u2);
        AssertSameProblemExceptTraceId(u1, u3);
        AssertSameProblemExceptTraceId(u1, u4);

        await using var db = database.CreateContext();
        Assert.Equal("W của B", (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == otherWeek, Ct)).Name);
        Assert.Equal("Trong R xóa", (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == liveWeekInTrashedRoadmap, Ct)).Name);
        Assert.Equal(0, await db.Weeks.AsNoTracking().CountAsync(w => w.RoadmapId == liveRoadmapA, Ct));
        Assert.Equal(0, await db.Weeks.AsNoTracking().CountAsync(w => w.RoadmapId == otherRoadmap && w.Id != otherWeek, Ct));
    }

    [Fact]
    public async Task Tuan_hoac_lo_trinh_bi_xoa_giua_luc_doc_va_luc_khoa_tra_404_khong_ghi_gi()
    {
        // Đổi tin roadmap_id/tuần đọc trước khóa mà không kiểm lại sau khóa thì sửa được dữ liệu đã xóa và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmap1 = await SeedRoadmapAsync(user.Id, "R1", BaseTime);
        var week1 = await SeedWeekAsync(user.Id, roadmap1, position: 1, name: "Tuần sẽ xóa", rowVersion: 0);

        var deleteWeekInterceptor = new RunAfterUnlockedReadInterceptor("roadmap_id", async () =>
        {
            await using var conn = new NpgsqlConnection(database.ApiConnectionString);
            await conn.OpenAsync(Ct);
            await using var cmd = new NpgsqlCommand("UPDATE weeks SET deleted_at = now() WHERE id = @id", conn);
            cmd.Parameters.AddWithValue("id", week1);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Ct));
        });

        await using (var customApi = CreateCustomHost(deleteWeekInterceptor))
        using (var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
            using var res = await client.PatchAsJsonAsync($"/api/weeks/{week1}", new { name = "Sửa sau xóa", version = 0 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            Assert.True(deleteWeekInterceptor.Triggered, "Interceptor phải chạy giữa bước đọc roadmap_id và bước khóa.");
        }

        var roadmap2 = await SeedRoadmapAsync(user.Id, "R2 sẽ xóa", BaseTime);
        var week2 = await SeedWeekAsync(user.Id, roadmap2, position: 1, name: "Tuần còn sống", rowVersion: 0);

        var deleteRoadmapInterceptor = new RunAfterUnlockedReadInterceptor("roadmap_id", async () =>
        {
            await using var conn = new NpgsqlConnection(database.ApiConnectionString);
            await conn.OpenAsync(Ct);
            await using var cmd = new NpgsqlCommand("UPDATE roadmaps SET deleted_at = now() WHERE id = @id", conn);
            cmd.Parameters.AddWithValue("id", roadmap2);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Ct));
        });

        await using (var customApi = CreateCustomHost(deleteRoadmapInterceptor))
        using (var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
            using var res = await client.PatchAsJsonAsync($"/api/weeks/{week2}", new { name = "Sửa sau xóa R", version = 0 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            Assert.True(deleteRoadmapInterceptor.Triggered, "Interceptor phải chạy giữa bước đọc roadmap_id và bước khóa.");
        }

        await using var db = database.CreateContext();
        var w1Stored = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == week1, Ct);
        Assert.Equal("Tuần sẽ xóa", w1Stored.Name);
        Assert.Equal(BaseTime, (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(r => r.Id == roadmap1, Ct)).UpdatedAt);

        var w2Stored = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == week2, Ct);
        Assert.Equal("Tuần còn sống", w2Stored.Name);
        Assert.Equal(BaseTime, (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(r => r.Id == roadmap2, Ct)).UpdatedAt);

        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task TC176_Doi_ten_tuan_khoa_lo_trinh_truoc_tuan_va_tra_404_khi_xoa()
    {
        // Đổi khóa weeks trước roadmaps hoặc bỏ khóa roadmaps ở PATCH tuần thì NOWAIT lỗi 55P03 hoặc sửa được tuần đã xóa và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var r = await SeedRoadmapAsync(user.Id, "Xóa lộ trình lúc đổi tên tuần", BaseTime);
        var w = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần cũ", rowVersion: 2);

        await using var otherConn = new NpgsqlConnection(database.ApiConnectionString);
        await otherConn.OpenAsync(Ct);
        await using var tx = await otherConn.BeginTransactionAsync(Ct);
        await using (var trash = new NpgsqlCommand("UPDATE roadmaps SET deleted_at = now() WHERE id = @id", otherConn, tx))
        {
            trash.Parameters.AddWithValue("id", r);
            Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
        }

        var patchTask = PatchWeekAsync(token, w, new { name = "Đổi lúc xóa", version = 2 });
        var waitedOnRoadmap = await WaitForBlockedByPidAsync(database.ApiConnectionString, otherConn.ProcessID, "roadmaps", patchTask, Ct);
        if (waitedOnRoadmap)
        {
            // Trong lúc chờ khóa roadmaps, PATCH tuần chưa được giữ khóa dòng tuần w.
            await using var checkWeekNotLocked = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE NOWAIT", otherConn, tx);
            checkWeekNotLocked.Parameters.AddWithValue("id", w);
            Assert.Equal(w, await checkWeekNotLocked.ExecuteScalarAsync(Ct));
        }

        await tx.CommitAsync(Ct);
        Assert.True(waitedOnRoadmap, "PATCH đổi tên tuần phải chờ khóa dòng roadmaps trước khi khóa tuần.");

        using (var res = await patchTask)
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await using var db = database.CreateContext();
        var storedWeek = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == w, Ct);
        Assert.Equal("Tuần cũ", storedWeek.Name);
        Assert.Equal(2, storedWeek.RowVersion);
        Assert.Equal(BaseTime, (await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == r, Ct)).UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r, Ct));
    }

    [Fact]
    public async Task TC176_Hai_lan_them_tuan_cung_structureVersion_mot_201_mot_409()
    {
        // Đổi bỏ kiểm structure_version trong câu UPDATE khóa lộ trình thì cả hai request đều trả 201 và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var r = await SeedRoadmapAsync(user.Id, "Thêm tuần đồng thời", BaseTime, structureVersion: 5);

        var pause = new PauseFirstInsertInterceptor("weeks");
        await using (var customApi = CreateCustomHost(pause))
        using (var client1 = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        using (var client2 = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            client2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var task1 = client1.PostAsJsonAsync($"/api/roadmaps/{r}/weeks", new { name = "Tuần A", structureVersion = 5 }, Ct);
            try
            {
                await pause.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
                Assert.True(pause.BlockingPid > 0, "Phải lấy được PID kết nối PostgreSQL đang giữ khóa.");
                var task2 = client2.PostAsJsonAsync($"/api/roadmaps/{r}/weeks", new { name = "Tuần B", structureVersion = 5 }, Ct);
                var observedLockWait = await WaitForBlockedByPidAsync(database.ApiConnectionString, pause.BlockingPid, "roadmaps", task2, Ct);
                pause.Release();

                Assert.True(observedLockWait, "Request thêm tuần thứ hai phải chờ khóa dòng roadmaps từ request đầu.");
                using var res1 = await task1;
                using var res2 = await task2;

                Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
                var created = await res1.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(6, created.GetProperty("structureVersion").GetInt32());

                var conflict = await ProblemAssert.IsAsync(res2, HttpStatusCode.Conflict, "version_conflict");
                Assert.Equal(6, conflict.GetProperty("currentVersion").GetInt32());
            }
            finally
            {
                pause.Release();
            }
        }

        await using var db = database.CreateContext();
        Assert.Equal(6, (await db.Roadmaps.AsNoTracking().SingleAsync(x => x.Id == r, Ct)).StructureVersion);
        Assert.Equal(1, await db.Weeks.AsNoTracking().CountAsync(w => w.RoadmapId == r, Ct));
        Assert.Equal(1, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r, Ct));
    }

    [Fact]
    public async Task Ghi_nhat_ky_loi_huy_ca_them_va_doi_ten_tuan()
    {
        // Đổi tách ghi tuần/đánh số lại khỏi transaction của nhật ký thì dữ liệu bị lưu dở và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var roadmapId = await SeedRoadmapAsync(user.Id, "Rollback tuần", BaseTime, structureVersion: 2);
        var w1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1", rowVersion: 3);
        var w2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2", rowVersion: 5);

        var interceptor = new FailActivityLogInsertInterceptor();
        await using var failingApi = CreateCustomHost(interceptor);

        using (var client = failingApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
            using var createRes = await client.PostAsJsonAsync($"/api/roadmaps/{roadmapId}/weeks", new { name = "Chèn lỗi", position = 1, structureVersion = 2 }, Ct);
            await ProblemAssert.IsAsync(createRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn ghi activity_logs khi thêm tuần.");

            interceptor.Reset();
            host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
            using var renameRes = await client.PatchAsJsonAsync($"/api/weeks/{w1}", new { name = "Đổi lỗi", version = 3 }, Ct);
            await ProblemAssert.IsAsync(renameRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(interceptor.Triggered, "Interceptor phải chặn ghi activity_logs khi đổi tên tuần.");
        }

        await using var db = database.CreateContext();
        var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
        Assert.Equal(2, roadmap.StructureVersion);
        Assert.Equal(BaseTime, roadmap.UpdatedAt);

        var weeks = await db.Weeks.AsNoTracking().Where(w => w.RoadmapId == roadmapId).OrderBy(w => w.Position).ToListAsync(Ct);
        Assert.Equal(2, weeks.Count);
        Assert.Equal((w1, 1, "Tuần 1", 3), (weeks[0].Id, weeks[0].Position, weeks[0].Name, weeks[0].RowVersion));
        Assert.Equal((w2, 2, "Tuần 2", 5), (weeks[1].Id, weeks[1].Position, weeks[1].Name, weeks[1].RowVersion));
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Thieu_Bearer_o_API_tuan_tra_401_va_body_hong_tra_400()
    {
        // Đổi bỏ RequireAuthorization hoặc để body sai kiểu trả 500 thì đỏ.
        var id = Guid.CreateVersion7();
        using (var unauth = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            using var post = await unauth.PostAsJsonAsync($"/api/roadmaps/{id}/weeks", new { name = "T", structureVersion = 0 }, Ct);
            await ProblemAssert.IsAsync(post, HttpStatusCode.Unauthorized, "unauthenticated");

            using var patch = await unauth.PatchAsJsonAsync($"/api/weeks/{id}", new { name = "T", version = 0 }, Ct);
            await ProblemAssert.IsAsync(patch, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        foreach (var bad in new[] { "null", "{", "", "{}", "{\"name\":123,\"structureVersion\":0}", "{\"structureVersion\":\"a\"}" })
        {
            using var res = await PostWeekJsonAsync(token, id, bad);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        foreach (var bad in new[] { "null", "{", "", "{}", "{\"name\":123,\"version\":0}", "{\"version\":\"a\"}" })
        {
            using var res = await PatchWeekJsonAsync(token, id, bad);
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

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "WeekTest/1.0", IPAddress.Parse(TestIpGenerator.NextIpv4()), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostWeekAsync(string token, Guid roadmapId, object payload, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync($"/api/roadmaps/{roadmapId}/weeks", payload, Ct);
    }

    private async Task<HttpResponseMessage> PostWeekJsonAsync(string token, Guid roadmapId, string rawJson)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsync($"/api/roadmaps/{roadmapId}/weeks", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
    }

    private async Task<HttpResponseMessage> PatchWeekAsync(string token, Guid weekId, object payload, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PatchAsJsonAsync($"/api/weeks/{weekId}", payload, Ct);
    }

    private async Task<HttpResponseMessage> PatchWeekJsonAsync(string token, Guid weekId, string rawJson)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PatchAsync($"/api/weeks/{weekId}", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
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

    private async Task<Guid> SeedWeekAsync(
        Guid userId, Guid roadmapId, int position, string? name, int rowVersion = 0, DateTimeOffset? deletedAt = null)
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

    public sealed class WeekHost(DatabaseFixture database) : IAsyncLifetime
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

        public int BlockingPid { get; private set; }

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
                BlockingPid = command.Connection is NpgsqlConnection npgsql ? npgsql.ProcessID : 0;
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
