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
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-04, FR-13, BR-06, BR-19, BR-20, BR-23, BR-31, BR-35, BR-42, NFR-02, NFR-07.
public sealed class ErrorLogTests : IClassFixture<ErrorLogTests.ErrorLogHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly ErrorLogHost host;

    public ErrorLogTests(ErrorLogHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC21_Tao_loi_thieu_hien_tuong_tra_400_du_truong_luu_tag_chu_thuong_khong_de_lai_rac()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Quan hệ một-nhiều");

        foreach (var badSymptom in new string?[] { null, "", "   \t  ", " \0 " })
        {
            using var res = await PostErrorLogAsync(token, new
            {
                symptom = badSymptom,
                rootCauseMd = "Nguyên nhân",
                fixMd = "Cách sửa",
                tags = new[] { "cors", "nextjs" },
                itemId,
            });
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("symptom", out _));
        }

        // NUL trong markdown phải bị từ chối 400 và không để lại lỗi hay tag nào.
        foreach (var badJson in new[]
                 {
                     new { symptom = "Lỗi hợp lệ", rootCauseMd = (string?)"a\0b", fixMd = (string?)"ok", tags = new[] { "tag-rac-1" }, itemId = (Guid?)null },
                     new { symptom = "Lỗi hợp lệ", rootCauseMd = (string?)"ok", fixMd = (string?)"c\0d", tags = new[] { "tag-rac-2" }, itemId = (Guid?)null },
                 })
        {
            using var res = await PostErrorLogAsync(token, badJson);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.ErrorLogs.AsNoTracking().CountAsync(e => e.UserId == user.Id, Ct));
            Assert.Equal(0, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct));
        }

        var logsBefore = host.Logs.Lines.Count;
        const string rootCause = "<script>alert(1)</script>\r\n\tThiếu HasForeignKey 😀   ";
        const string secretSymptom = "FK lỗi mật khi migrate";
        Guid errorLogId;
        using (var created = await PostErrorLogAsync(token, new
        {
            symptom = $"  {secretSymptom}\0  ",
            rootCauseMd = rootCause,
            fixMd = "",
            tags = new[] { "CORS", "NextJS" },
            itemId,
        }))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var body = await created.Content.ReadFromJsonAsync<JsonElement>(Ct);
            errorLogId = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/error-logs/{errorLogId}", created.Headers.Location?.OriginalString);
            Assert.Equal(0, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        }

        using (var getRes = await GetErrorLogAsync(token, errorLogId))
        {
            Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
            var body = await getRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(secretSymptom, body.GetProperty("symptom").GetString());
            Assert.Equal(Encoding.UTF8.GetBytes(rootCause), Encoding.UTF8.GetBytes(body.GetProperty("rootCauseMd").GetString()!));
            Assert.Equal(JsonValueKind.Null, body.GetProperty("fixMd").ValueKind);
            Assert.Equal(["cors", "nextjs"], body.GetProperty("tags").EnumerateArray().Select(x => x.GetString()!).ToArray());
            Assert.Equal(itemId, body.GetProperty("itemId").GetGuid());
            Assert.Equal("Quan hệ một-nhiều", body.GetProperty("itemTitle").GetString());
            Assert.Equal(0, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
            Assert.Equal(BaseTime, body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        // NFR-07: không ghi hiện tượng, nguyên nhân, cách sửa hoặc tag vào log.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains(secretSymptom, StringComparison.Ordinal)
            || line.Contains("alert(1)", StringComparison.Ordinal)
            || line.Contains("HasForeignKey", StringComparison.Ordinal)
            || line.Contains("nextjs", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task TC21b_TC182_Chuan_hoa_tag_moc_bien_10_11_30_31_va_tu_choi_khong_de_lai_loi_hay_tag()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // 11 tag khác nhau và tag 31 ký tự trên POST -> 400, không tạo lỗi hay tag.
        var tags11 = Enumerable.Range(1, 11).Select(i => $"t-{i}").ToArray();
        using (var r11 = await PostErrorLogAsync(token, new { symptom = "Lỗi 11 tag", tags = tags11 }))
        {
            var body = await ProblemAssert.IsAsync(r11, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("tags", out _));
        }

        using (var r31 = await PostErrorLogAsync(token, new { symptom = "Lỗi tag 31", tags = new[] { new string('x', 31) } }))
        {
            var body = await ProblemAssert.IsAsync(r31, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("tags", out _));
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.ErrorLogs.AsNoTracking().CountAsync(e => e.UserId == user.Id, Ct));
            Assert.Equal(0, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct));
        }

        // (a) Chuẩn hóa gộp trùng, bỏ rỗng và NUL.
        Guid logA;
        using (var resA = await PostErrorLogAsync(token, new { symptom = "Lỗi A", tags = new[] { " Docker ", "docker", "", "   ", "\0", "EF-Core" } }))
        {
            Assert.Equal(HttpStatusCode.Created, resA.StatusCode);
            logA = (await resA.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var getA = await GetErrorLogAsync(token, logA))
        {
            var body = await getA.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(["docker", "ef-core"], body.GetProperty("tags").EnumerateArray().Select(x => x.GetString()!).ToArray());
        }

        // (b) 12 tag gộp còn 10 và tag đúng 30 ký tự (có khoảng trắng + NUL thừa).
        var tag30 = "  " + new string('z', 15) + "\0" + new string('y', 15) + "  ";
        var twelveDedupTo10 = Enumerable.Range(1, 9).Select(i => $"m-{i}").Concat([tag30, " M-1 ", "M-2\0"]).ToArray();
        using (var res10 = await PostErrorLogAsync(token, new { symptom = "Lỗi 10 tag", tags = twelveDedupTo10 }))
        {
            Assert.Equal(HttpStatusCode.Created, res10.StatusCode);
            var id10 = (await res10.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
            using var get10 = await GetErrorLogAsync(token, id10);
            var tags = (await get10.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("tags")
                .EnumerateArray().Select(x => x.GetString()!).ToArray();
            Assert.Equal(10, tags.Length);
            Assert.Contains(new string('z', 15) + new string('y', 15), tags);
        }

        // Từ chối 11 tag và tag 31 ký tự trên PUT cũng không làm đổi bản ghi hay tạo tag mới.
        int tagsCountBefore;
        await using (var db = database.CreateContext())
        {
            tagsCountBefore = await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct);
        }
        using (var put11 = await PutErrorLogAsync(token, logA, new { symptom = "Đổi", tags = tags11, version = 0 }))
        {
            await ProblemAssert.IsAsync(put11, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var put31 = await PutErrorLogAsync(token, logA, new { symptom = "Đổi", tags = new[] { new string('k', 31) }, version = 0 }))
        {
            await ProblemAssert.IsAsync(put31, HttpStatusCode.BadRequest, "validation_failed");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(tagsCountBefore, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct));
            Assert.Equal(0, (await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == logA, Ct)).RowVersion);
        }
    }

    [Fact]
    public async Task TC23_TC184_Tu_luu_xung_dot_409_khong_ghi_de_va_hai_lan_luu_dan_xen_tat_dinh()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var logId = await SeedErrorLogAsync(user.Id, "Ban đầu", "RC 5", "Fix 5", null, rowVersion: 5, updatedAt: BaseTime, tagNames: ["cors"]);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var tab1 = await PutErrorLogAsync(token, logId, new
        {
            symptom = "Tab 1",
            rootCauseMd = "RC tab 1",
            fixMd = "Fix tab 1",
            tags = new[] { "ef-core", "docker" },
            itemId = (Guid?)null,
            version = 5,
        }))
        {
            Assert.Equal(HttpStatusCode.OK, tab1.StatusCode);
            var body = await tab1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(6, body.GetProperty("version").GetInt32());
        }

        // Tab 2 gửi version 5 cũ với nội dung khác -> 409, không có trường server (không cho ghi đè).
        using (var tab2 = await PutErrorLogAsync(token, logId, new
        {
            symptom = "Tab 2",
            rootCauseMd = "RC tab 2",
            fixMd = "Fix tab 2",
            tags = new[] { "k8s" },
            itemId = (Guid?)null,
            version = 5,
        }))
        {
            var body = await ProblemAssert.IsAsync(tab2, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal("Dữ liệu vừa thay đổi ở nơi khác", body.GetProperty("title").GetString());
            Assert.Equal(6, body.GetProperty("currentVersion").GetInt32());
            Assert.False(body.TryGetProperty("server", out _));
        }

        // Hai lần lưu đan xen tất định cùng version 6 -> đúng một lần 200 (v7), một lần 409; nội dung và tag cùng thuộc lần thắng.
        var gate = new PauseAfterErrorLogLockInterceptor();
        await using var customApi = CreateCustomHost(gate);
        using (var client1 = customApi.CreateBffClient(clientIp: "10.21.0.1"))
        using (var client2 = customApi.CreateBffClient(clientIp: "10.21.0.2"))
        {
            client1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            client2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            gate.Arm();
            var req1 = client1.PutAsJsonAsync($"/api/error-logs/{logId}", new
            {
                symptom = "Winner",
                rootCauseMd = "RC Winner",
                fixMd = "Fix Winner",
                tags = new[] { "alpha", "beta" },
                itemId = (Guid?)null,
                version = 6,
            }, Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var req2 = client2.PutAsJsonAsync($"/api/error-logs/{logId}", new
            {
                symptom = "Loser",
                rootCauseMd = "RC Loser",
                fixMd = "Fix Loser",
                tags = new[] { "gamma" },
                itemId = (Guid?)null,
                version = 6,
            }, Ct);
            var observedWait = await WaitForLockAsync(database.ApiConnectionString, "error_logs", Ct);
            Assert.True(observedWait, "Lần lưu thứ hai phải chờ khóa FOR NO KEY UPDATE trên error_logs.");
            gate.Release();

            using var res1 = await req1;
            using var res2 = await req2;
            Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
            var conflictBody = await ProblemAssert.IsAsync(res2, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(7, conflictBody.GetProperty("currentVersion").GetInt32());
        }

        using (var detail = await GetErrorLogAsync(token, logId))
        {
            var body = await detail.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Winner", body.GetProperty("symptom").GetString());
            Assert.Equal("RC Winner", body.GetProperty("rootCauseMd").GetString());
            Assert.Equal("Fix Winner", body.GetProperty("fixMd").GetString());
            Assert.Equal(["alpha", "beta"], body.GetProperty("tags").EnumerateArray().Select(x => x.GetString()!).ToArray());
            Assert.Equal(7, body.GetProperty("version").GetInt32());
        }
    }

    [Fact]
    public async Task TC61_TC185_Xoa_loi_giu_updated_at_version_tag_xoa_dau_vet_va_hai_lan_xoa_cung_luc()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var prevItem = await SeedItemAsync(user.Id, "Mục cũ", deletedAt: BaseTime);
        var logId = await SeedErrorLogAsync(user.Id, "Hiện tượng mật", "Nguyên nhân mật", "Cách sửa mật", null, rowVersion: 5, updatedAt: BaseTime, tagNames: ["cors", "docker"]);
        var logConcurrent = await SeedErrorLogAsync(user.Id, "Xóa đồng thời", null, null, null, rowVersion: 1, updatedAt: BaseTime, tagNames: ["ef-core"]);

        await using (var db = database.CreateContext())
        {
            await db.ErrorLogs.Where(e => e.Id == logId).ExecuteUpdateAsync(s => s
                .SetProperty(e => e.UnlinkedBatchId, Guid.CreateVersion7())
                .SetProperty(e => e.PrevItemId, prevItem)
                .SetProperty(e => e.UnlinkedAt, BaseTime), Ct);
        }

        // Lỗi khi ghi activity_logs phải rollback việc xóa mềm.
        var failLog = new FailActivityLogInsertInterceptor();
        await using (var failingApi = CreateCustomHost(failLog))
        using (var client = failingApi.CreateBffClient(clientIp: "10.21.1.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var failRes = await client.DeleteAsync($"/api/error-logs/{logId}", Ct);
            await ProblemAssert.IsAsync(failRes, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(failLog.Triggered);
        }

        await using (var db = database.CreateContext())
        {
            Assert.True(await db.ErrorLogs.AsNoTracking().AnyAsync(e => e.Id == logId, Ct));
        }

        // Nhảy 4 phút (< TTL 5 phút của access token).
        var logsBefore = host.Logs.Lines.Count;
        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        Guid batchId;
        using (var delRes = await DeleteErrorLogAsync(token, logId))
        {
            Assert.Equal(HttpStatusCode.OK, delRes.StatusCode);
            var body = await delRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(BaseTime.AddMinutes(4).AddSeconds(10), body.GetProperty("undoExpiresAt").GetDateTimeOffset());
        }

        using (var delAgain = await DeleteErrorLogAsync(token, logId))
        {
            await ProblemAssert.IsAsync(delAgain, HttpStatusCode.NotFound, "not_found");
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking().SingleAsync(e => e.Id == logId, Ct);
            Assert.Equal(BaseTime.AddMinutes(4), stored.DeletedAt);
            Assert.Equal(batchId, stored.DeletedBatchId);
            Assert.Equal(BaseTime, stored.UpdatedAt);
            Assert.Equal(5, stored.RowVersion);
            Assert.Null(stored.UnlinkedBatchId);
            Assert.Null(stored.PrevItemId);
            Assert.Null(stored.UnlinkedAt);

            // Tag liên kết vẫn giữ nguyên (BR-36).
            Assert.Equal(2, await db.ErrorLogTags.AsNoTracking().CountAsync(x => x.ErrorLogId == logId, Ct));

            var logEntry = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == logId, Ct);
            Assert.Equal(ActivityEntityType.ErrorLog, logEntry.EntityType);
            Assert.Equal(ActivityAction.Deleted, logEntry.Action);
            Assert.DoesNotContain("Hiện tượng mật", logEntry.After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain("Nguyên nhân mật", logEntry.After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain("Cách sửa mật", logEntry.After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain("cors", logEntry.After ?? "", StringComparison.Ordinal);
        }

        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains("Hiện tượng mật", StringComparison.Ordinal)
            || line.Contains("Nguyên nhân mật", StringComparison.Ordinal));

        // Hai lần xóa cùng lúc tất định -> một 200, một 404, chỉ một dòng nhật ký.
        var gate = new PauseAfterErrorLogLockInterceptor();
        await using var customApi = CreateCustomHost(gate);
        using (var c1 = customApi.CreateBffClient(clientIp: "10.21.1.2"))
        using (var c2 = customApi.CreateBffClient(clientIp: "10.21.1.3"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            c2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            gate.Arm();
            var d1 = c1.DeleteAsync($"/api/error-logs/{logConcurrent}", Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var d2 = c2.DeleteAsync($"/api/error-logs/{logConcurrent}", Ct);
            Assert.True(await WaitForLockAsync(database.ApiConnectionString, "error_logs", Ct), "Lần xóa thứ hai phải chờ khóa dòng.");
            gate.Release();

            using var r1 = await d1;
            using var r2 = await d2;
            Assert.Equal(HttpStatusCode.OK, r1.StatusCode);
            await ProblemAssert.IsAsync(r2, HttpStatusCode.NotFound, "not_found");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == logConcurrent, Ct));
        }
    }

    [Fact]
    public async Task TC98_IDOR_loi_nguoi_khac_thung_rac_khong_ton_tai_404_giong_nhau_va_tao_muc_nguoi_khac_400()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var trashedId = await SeedErrorLogAsync(userA.Id, "Thùng rác", null, null, null, 0, BaseTime, deletedAt: BaseTime);
        var otherId = await SeedErrorLogAsync(userB.Id, "Của B", "RC B", "Fix B", null, 2, BaseTime, tagNames: ["b-tag"]);

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await GetErrorLogAsync(tokenA, missingId), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await GetErrorLogAsync(tokenA, trashedId), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await GetErrorLogAsync(tokenA, otherId), HttpStatusCode.NotFound, "not_found"));

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await PutErrorLogAsync(tokenA, missingId, new { symptom = "x", tags = Array.Empty<string>(), version = 0 }), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await PutErrorLogAsync(tokenA, trashedId, new { symptom = "x", tags = Array.Empty<string>(), version = 0 }), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await PutErrorLogAsync(tokenA, otherId, new { symptom = "x", tags = Array.Empty<string>(), version = 0 }), HttpStatusCode.NotFound, "not_found"));

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await DeleteErrorLogAsync(tokenA, missingId), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await DeleteErrorLogAsync(tokenA, trashedId), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await DeleteErrorLogAsync(tokenA, otherId), HttpStatusCode.NotFound, "not_found"));

        using (var enRes = await GetErrorLogAsync(tokenA, otherId, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(enRes, HttpStatusCode.NotFound, "not_found");
            Assert.Equal("Not found", body.GetProperty("title").GetString());
        }

        // Dữ liệu của B không hề thay đổi.
        await using (var db = database.CreateContext())
        {
            var bLog = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == otherId, Ct);
            Assert.Equal("Của B", bLog.Symptom);
            Assert.Equal(2, bLog.RowVersion);
            Assert.Null(bLog.DeletedAt);
        }

        // POST với mục không tồn tại, đã xóa, cha đã xóa, của B đều trả 400 giống hệt và không để lại rác.
        var missingItem = Guid.CreateVersion7();
        var trashedItem = await SeedItemAsync(userA.Id, "Mục đã xóa", deletedAt: BaseTime);
        var weekTrashedItem = await SeedItemAsync(userA.Id, "Tuần đã xóa", weekDeletedAt: BaseTime);
        var roadmapTrashedItem = await SeedItemAsync(userA.Id, "Lộ trình đã xóa", roadmapDeletedAt: BaseTime);
        var otherItem = await SeedItemAsync(userB.Id, "Mục của B");

        var problems = new List<JsonElement>();
        foreach (var badItem in new[] { missingItem, trashedItem, weekTrashedItem, roadmapTrashedItem, otherItem })
        {
            using var res = await PostErrorLogAsync(tokenA, new { symptom = "Lỗi", tags = new[] { "tag-khong-luu" }, itemId = badItem });
            problems.Add(await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed"));
        }

        AssertSameProblemExceptTraceId([.. problems]);
        Assert.All(problems, p => Assert.Equal("Mục học không tồn tại.", p.GetProperty("errors").GetProperty("itemId")[0].GetString()));

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.ErrorLogs.AsNoTracking().CountAsync(e => e.UserId == userA.Id, Ct));
            Assert.Equal(0, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == userA.Id, Ct));
        }
    }

    [Fact]
    public async Task TC165_Xoa_muc_va_tao_tu_luu_loi_ca_hai_thu_tu_tat_dinh()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // Thứ tự 1: xóa mục giữ khóa trước -> POST chờ rồi 400; PUT chờ rồi 200 kèm itemId = null.
        var item1Post = await SeedItemAsync(user.Id, "Mục xóa trước POST");
        var item1Put = await SeedItemAsync(user.Id, "Mục xóa trước PUT");
        var log1 = await SeedErrorLogAsync(user.Id, "Gốc", null, null, null, 0, BaseTime);

        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var del = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", lockConn, tx))
            {
                del.Parameters.AddWithValue("id", item1Post);
                Assert.Equal(1, await del.ExecuteNonQueryAsync(Ct));
            }

            var postTask = PostErrorLogAsync(token, new { symptom = "Gắn mục", tags = new[] { "x" }, itemId = item1Post });
            Assert.True(await WaitForLockAsync(database.ApiConnectionString, "items", Ct), "POST phải chờ khóa dòng items.");
            await tx.CommitAsync(Ct);

            using var res = await postTask;
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("itemId", out _));
        }

        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var del = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", lockConn, tx))
            {
                del.Parameters.AddWithValue("id", item1Put);
                Assert.Equal(1, await del.ExecuteNonQueryAsync(Ct));
            }

            var putTask = PutErrorLogAsync(token, log1, new { symptom = "Đã sửa", tags = Array.Empty<string>(), itemId = item1Put, version = 0 });
            Assert.True(await WaitForLockAsync(database.ApiConnectionString, "items", Ct), "PUT phải chờ khóa dòng items.");
            await tx.CommitAsync(Ct);

            using var res = await putTask;
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
        }

        // Thứ tự 2: POST/PUT khóa FOR SHARE trước -> xóa mục chờ -> thả -> xóa mục gỡ liên kết.
        var item2Post = await SeedItemAsync(user.Id, "Mục giữ khóa POST");
        var item2Put = await SeedItemAsync(user.Id, "Mục giữ khóa PUT");
        var log2 = await SeedErrorLogAsync(user.Id, "Gốc 2", null, null, null, 0, BaseTime);
        var gate = new PauseAfterForShareInterceptor();
        await using var customApi = CreateCustomHost(gate);

        using (var client = customApi.CreateBffClient(clientIp: "10.21.2.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            gate.Arm();
            var postTask = client.PostAsJsonAsync("/api/error-logs", new { symptom = "Gắn 2", tags = Array.Empty<string>(), itemId = item2Post }, Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var deleteTask = DeleteItemAndUnlinkErrorLogsAsync(item2Post);
            Assert.True(await WaitForLockAsync(database.ApiConnectionString, "items", Ct), "Xóa mục phải chờ FOR SHARE của POST.");
            gate.Release();

            using (var res = await postTask)
            {
                Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            }

            Assert.Equal(1, await deleteTask);
        }

        using (var client = customApi.CreateBffClient(clientIp: "10.21.2.2"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            gate.Arm();
            var putTask = client.PutAsJsonAsync($"/api/error-logs/{log2}", new { symptom = "Gắn PUT 2", tags = Array.Empty<string>(), itemId = item2Put, version = 0 }, Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var deleteTask = DeleteItemAndUnlinkErrorLogsAsync(item2Put);
            Assert.True(await WaitForLockAsync(database.ApiConnectionString, "items", Ct), "Xóa mục phải chờ FOR SHARE của PUT.");
            gate.Release();

            using (var res = await putTask)
            {
                Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            }

            Assert.Equal(1, await deleteTask);
        }

        await using var db = database.CreateContext();
        Assert.False(await db.ErrorLogs.AsNoTracking().AnyAsync(e => e.ItemId == item1Post || e.ItemId == item2Post || e.ItemId == item1Put || e.ItemId == item2Put, Ct));
        var storedLog2 = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == log2, Ct);
        Assert.Null(storedLog2.ItemId);
        Assert.Equal(item2Put, storedLog2.PrevItemId);
    }

    [Fact]
    public async Task TC189_Tu_luu_khi_muc_da_xoa_giu_dau_vet_muc_nguoi_khac_va_loi_da_xoa()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var itemA = await SeedItemAsync(userA.Id, "Mục A");
        var itemNew = await SeedItemAsync(userA.Id, "Mục mới");
        var itemB = await SeedItemAsync(userB.Id, "Mục B");
        var missingItem = Guid.CreateVersion7();

        var batchId = Guid.CreateVersion7();
        var logId = await SeedErrorLogAsync(userA.Id, "E", "RC", "Fix", itemA, rowVersion: 1, updatedAt: BaseTime, tagNames: ["cors"]);
        await using (var db = database.CreateContext())
        {
            await db.Items.Where(i => i.Id == itemA).ExecuteUpdateAsync(s => s.SetProperty(i => i.DeletedAt, BaseTime), Ct);
            await db.ErrorLogs.Where(e => e.Id == logId).ExecuteUpdateAsync(s => s
                .SetProperty(e => e.ItemId, (Guid?)null)
                .SetProperty(e => e.UnlinkedBatchId, batchId)
                .SetProperty(e => e.PrevItemId, itemA)
                .SetProperty(e => e.UnlinkedAt, BaseTime), Ct);
        }

        // (a) Mục đã xóa -> vẫn lưu nội dung và tag, trả itemId null, giữ nguyên 3 cột dấu vết.
        using (var resA = await PutErrorLogAsync(tokenA, logId, new
        {
            symptom = "E mới",
            rootCauseMd = "RC mới",
            fixMd = "Fix mới",
            tags = new[] { "cors", "ef-core" },
            itemId = itemA,
            version = 1,
        }))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var body = await resA.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == logId, Ct);
            Assert.Equal("E mới", stored.Symptom);
            Assert.Null(stored.ItemId);
            Assert.Equal(batchId, stored.UnlinkedBatchId);
            Assert.Equal(itemA, stored.PrevItemId);
            Assert.Equal(BaseTime, stored.UnlinkedAt);
        }

        // (b) Mục của người khác trả 200 itemId: null giống hệt mục không tồn tại.
        JsonElement bodyOther;
        JsonElement bodyMissing;
        using (var resOther = await PutErrorLogAsync(tokenA, logId, new { symptom = "E B", tags = new[] { "cors" }, itemId = itemB, version = 2 }))
        {
            Assert.Equal(HttpStatusCode.OK, resOther.StatusCode);
            bodyOther = await resOther.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, bodyOther.GetProperty("itemId").ValueKind);
        }

        using (var resMissing = await PutErrorLogAsync(tokenA, logId, new { symptom = "E M", tags = new[] { "cors" }, itemId = missingItem, version = 3 }))
        {
            Assert.Equal(HttpStatusCode.OK, resMissing.StatusCode);
            bodyMissing = await resMissing.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, bodyMissing.GetProperty("itemId").ValueKind);
        }

        Assert.Equal(bodyOther.EnumerateObject().Select(p => p.Name), bodyMissing.EnumerateObject().Select(p => p.Name));

        // Gắn sang mục sống mới phải xóa trắng 3 cột dấu vết.
        using (var resRelink = await PutErrorLogAsync(tokenA, logId, new { symptom = "E M", tags = new[] { "cors" }, itemId = itemNew, version = 4 }))
        {
            Assert.Equal(HttpStatusCode.OK, resRelink.StatusCode);
            var body = await resRelink.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(itemNew, body.GetProperty("itemId").GetGuid());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == logId, Ct);
            Assert.Null(stored.UnlinkedBatchId);
            Assert.Null(stored.PrevItemId);
            Assert.Null(stored.UnlinkedAt);
        }

        // (c) Bản ghi lỗi đã ở thùng rác -> 404.
        var trashedLog = await SeedErrorLogAsync(userA.Id, "Đã xóa", null, null, null, 0, BaseTime, deletedAt: BaseTime);
        using (var resC = await PutErrorLogAsync(tokenA, trashedLog, new { symptom = "Mới", tags = Array.Empty<string>(), version = 0 }))
        {
            await ProblemAssert.IsAsync(resC, HttpStatusCode.NotFound, "not_found");
        }
    }

    [Fact]
    public async Task TC190a_Tu_luu_y_het_dao_thu_tu_tag_version_hien_tai_va_cu_tra_200_khong_ghi_DB()
    {
        var spy = new ErrorLogSqlSpyInterceptor();
        await using var customApi = CreateCustomHost(spy);

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Mục học");
        var logId = await SeedErrorLogAsync(user.Id, "Lỗi E", "RC", "Fix", itemId, rowVersion: 3, updatedAt: BaseTime, tagNames: ["cors", "ef-core"]);

        using var client = customApi.CreateBffClient(clientIp: "10.21.3.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        spy.Reset();
        foreach (var ver in new[] { 3, 2 })
        {
            using var res = await client.PutAsJsonAsync($"/api/error-logs/{logId}", new
            {
                symptom = "  Lỗi E  ",
                rootCauseMd = "RC",
                fixMd = "Fix",
                tags = new[] { "EF-Core", " cors ", "CORS" },
                itemId,
                version = ver,
            }, Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(3, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        Assert.Equal(0, spy.UpdateErrorLogsCount);

        await using var db = database.CreateContext();
        var stored = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == logId, Ct);
        Assert.Equal(3, stored.RowVersion);
        Assert.Equal(BaseTime, stored.UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == logId, Ct));
    }

    [Fact]
    public async Task TC191_POST_thieu_tags_va_PUT_thieu_null_rong_tags()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // POST thiếu trường tags -> 201, không có tag.
        Guid createdId;
        using (var postRes = await SendRawJsonAsync(HttpMethod.Post, "/api/error-logs", token, "{\"symptom\":\"Không tag\"}"))
        {
            Assert.Equal(HttpStatusCode.Created, postRes.StatusCode);
            createdId = (await postRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var getCreated = await GetErrorLogAsync(token, createdId))
        {
            var body = await getCreated.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Empty(body.GetProperty("tags").EnumerateArray());
        }

        // PUT thiếu tags hoặc tags: null -> 400, giữ nguyên tag cũ.
        var logWithTags = await SeedErrorLogAsync(user.Id, "Có 2 tag", null, null, null, 0, BaseTime, tagNames: ["cors", "docker"]);
        foreach (var badJson in new[]
                 {
                     "{\"symptom\":\"Có 2 tag\",\"version\":0}",
                     "{\"symptom\":\"Có 2 tag\",\"tags\":null,\"version\":0}",
                 })
        {
            using var res = await SendRawJsonAsync(HttpMethod.Put, $"/api/error-logs/{logWithTags}", token, badJson);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("tags", out _));
        }

        using (var stillHasTags = await GetErrorLogAsync(token, logWithTags))
        {
            var tags = (await stillHasTags.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("tags")
                .EnumerateArray().Select(x => x.GetString()!).ToArray();
            Assert.Equal(["cors", "docker"], tags);
        }

        // PUT tags: [] -> 200, bỏ hết tag.
        using (var clearRes = await PutErrorLogAsync(token, logWithTags, new { symptom = "Có 2 tag", tags = Array.Empty<string>(), version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, clearRes.StatusCode);
        }

        using (var afterClear = await GetErrorLogAsync(token, logWithTags))
        {
            Assert.Empty((await afterClear.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("tags").EnumerateArray());
        }
    }

    [Fact]
    public async Task Bien_204800_byte_UTF8_body_chunked_qua_tran_va_version_0_thieu_am()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var symptom50 = new string('á', 50); // 100 byte UTF-8
        var rc = new string('a', 100_000);
        var fixExact = new string('b', 104_700); // tổng = 204.800
        var fixOver = new string('b', 104_701); // tổng = 204.801

        Guid logId;
        using (var okCreate = await PostErrorLogAsync(token, new { symptom = symptom50, rootCauseMd = rc, fixMd = fixExact, tags = Array.Empty<string>() }))
        {
            Assert.Equal(HttpStatusCode.Created, okCreate.StatusCode);
            logId = (await okCreate.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var overCreate = await PostErrorLogAsync(token, new { symptom = symptom50, rootCauseMd = rc, fixMd = fixOver, tags = Array.Empty<string>() }))
        {
            var body = await ProblemAssert.IsAsync(overCreate, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        using (var okPut = await PutErrorLogAsync(token, logId, new { symptom = symptom50, rootCauseMd = rc, fixMd = fixExact, tags = Array.Empty<string>(), version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, okPut.StatusCode);
        }

        using (var overPut = await PutErrorLogAsync(token, logId, new { symptom = symptom50, rootCauseMd = rc, fixMd = fixOver, tags = Array.Empty<string>(), version = 0 }))
        {
            var body = await ProblemAssert.IsAsync(overPut, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        // Body JSON có ký tự thoát (\u0022 * 204.799 ≈ 1,23 MB < 2 MB, tổng nội dung = 204.800 byte).
        var escaped = string.Concat(Enumerable.Repeat("\\u0022", 204_799));
        using (var escPost = await SendRawJsonAsync(HttpMethod.Post, "/api/error-logs", token, $"{{\"symptom\":\"a\",\"rootCauseMd\":\"{escaped}\"}}"))
        {
            Assert.Equal(HttpStatusCode.Created, escPost.StatusCode);
        }

        // Body chunked không Content-Length vượt 2 MB -> 413 kèm limitBytes.
        var over2MbJson = new string(' ', (2 * 1024 * 1024) + 1) + "{\"symptom\":\"a\",\"tags\":[],\"version\":0}";
        using (var postChunked = await SendChunkedJsonAsync(HttpMethod.Post, "/api/error-logs", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(postChunked, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        using (var putChunked = await SendChunkedJsonAsync(HttpMethod.Put, $"/api/error-logs/{logId}", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(putChunked, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        // Mô phỏng Kestrel ném BadHttpRequestException(413) trên luồng chunked.
        var throws = 0;
        await using (var throwingHost = CreateThrowingBodyHost(() => Interlocked.Increment(ref throws)))
        using (var client = throwingHost.CreateBffClient(clientIp: "10.21.4.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var postReq = new HttpRequestMessage(HttpMethod.Post, "/api/error-logs") { Content = new ChunkedUtf8JsonContent("{\"symptom\":\"a\"}") };
            var postBody = await ProblemAssert.IsAsync(await client.SendAsync(postReq, Ct), HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, postBody.GetProperty("limitBytes").GetInt32());

            using var putReq = new HttpRequestMessage(HttpMethod.Put, $"/api/error-logs/{logId}") { Content = new ChunkedUtf8JsonContent("{\"symptom\":\"a\",\"tags\":[],\"version\":0}") };
            var putBody = await ProblemAssert.IsAsync(await client.SendAsync(putReq, Ct), HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, putBody.GetProperty("limitBytes").GetInt32());
        }

        Assert.Equal(2, throws);

        // Biên version: thiếu, null, -1 đều 400.
        foreach (var badVersionJson in new[]
                 {
                     "{\"symptom\":\"a\",\"tags\":[]}",
                     "{\"symptom\":\"a\",\"tags\":[],\"version\":null}",
                     "{\"symptom\":\"a\",\"tags\":[],\"version\":-1}",
                 })
        {
            using var res = await SendRawJsonAsync(HttpMethod.Put, $"/api/error-logs/{logId}", token, badVersionJson);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("version", out _));
        }
    }

    [Fact]
    public async Task Thieu_Bearer_o_ca_6_API_tra_401()
    {
        var id = Guid.CreateVersion7();
        using var client = host.Api.CreateBffClient(clientIp: "10.21.5.1");

        await ProblemAssert.IsAsync(await client.GetAsync("/api/error-logs", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.PostAsJsonAsync("/api/error-logs", new { symptom = "x" }, Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.GetAsync($"/api/error-logs/{id}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.PutAsJsonAsync($"/api/error-logs/{id}", new { symptom = "x", tags = Array.Empty<string>(), version = 0 }, Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.DeleteAsync($"/api/error-logs/{id}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.GetAsync("/api/tags", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    private static void AssertSameProblemExceptTraceId(params JsonElement[] problems)
    {
        var first = problems[0];
        foreach (var p in problems.Skip(1))
        {
            Assert.Equal(first.GetProperty("status").GetInt32(), p.GetProperty("status").GetInt32());
            Assert.Equal(first.GetProperty("code").GetString(), p.GetProperty("code").GetString());
            Assert.Equal(first.GetProperty("title").GetString(), p.GetProperty("title").GetString());
            Assert.Equal(first.GetProperty("detail").GetString(), p.GetProperty("detail").GetString());
        }
    }

    private static async Task<bool> WaitForLockAsync(string connectionString, string tableName, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            await using var cmd = new NpgsqlCommand(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE @pattern)",
                conn);
            cmd.Parameters.AddWithValue("pattern", $"%{tableName}%");
            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    private async Task<int> DeleteItemAndUnlinkErrorLogsAsync(Guid itemId)
    {
        await using var conn = new NpgsqlConnection(database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        await using var tx = await conn.BeginTransactionAsync(Ct);
        await using (var delItem = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", conn, tx))
        {
            delItem.Parameters.AddWithValue("id", itemId);
            Assert.Equal(1, await delItem.ExecuteNonQueryAsync(Ct));
        }

        int unlinked;
        await using (var unlink = new NpgsqlCommand(
            "UPDATE error_logs SET item_id = NULL, unlinked_batch_id = @batch, prev_item_id = @id, unlinked_at = now() WHERE item_id = @id AND deleted_at IS NULL",
            conn, tx))
        {
            unlink.Parameters.AddWithValue("batch", Guid.CreateVersion7());
            unlink.Parameters.AddWithValue("id", itemId);
            unlinked = await unlink.ExecuteNonQueryAsync(Ct);
        }

        await tx.CommitAsync(Ct);
        return unlinked;
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "ErrorLogTest/1.0", IPAddress.Parse("10.21.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostErrorLogAsync(string token, object payload)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsJsonAsync("/api/error-logs", payload, Ct);
    }

    private async Task<HttpResponseMessage> GetErrorLogAsync(string token, Guid id, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.GetAsync($"/api/error-logs/{id}", Ct);
    }

    private async Task<HttpResponseMessage> PutErrorLogAsync(string token, Guid id, object payload)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.3");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PutAsJsonAsync($"/api/error-logs/{id}", payload, Ct);
    }

    private async Task<HttpResponseMessage> DeleteErrorLogAsync(string token, Guid id)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.4");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.DeleteAsync($"/api/error-logs/{id}", Ct);
    }

    private async Task<HttpResponseMessage> SendRawJsonAsync(HttpMethod method, string path, string token, string json)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.5");
        using var request = new HttpRequestMessage(method, path)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request, Ct);
    }

    private async Task<HttpResponseMessage> SendChunkedJsonAsync(HttpMethod method, string path, string token, string json)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.21.8.5");
        var content = new ChunkedUtf8JsonContent(json);
        Assert.Null(content.Headers.ContentLength);
        using var request = new HttpRequestMessage(method, path) { Content = content };
        request.Headers.TransferEncodingChunked = true;
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request, Ct);
    }

    private async Task<Guid> SeedItemAsync(
        Guid userId,
        string title,
        DateTimeOffset? deletedAt = null,
        DateTimeOffset? weekDeletedAt = null,
        DateTimeOffset? roadmapDeletedAt = null)
    {
        await using var db = database.CreateContext();
        var roadmap = new Roadmap { UserId = userId, Title = "R", DeletedAt = roadmapDeletedAt, CreatedAt = BaseTime, UpdatedAt = BaseTime };
        var week = new Week { UserId = userId, RoadmapId = roadmap.Id, Position = 1, DeletedAt = weekDeletedAt, CreatedAt = BaseTime, UpdatedAt = BaseTime };
        var item = new Item
        {
            UserId = userId,
            RoadmapId = roadmap.Id,
            WeekId = week.Id,
            Position = 1,
            Title = title,
            Status = ItemStatus.Todo,
            DeletedAt = deletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        db.Roadmaps.Add(roadmap);
        db.Weeks.Add(week);
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        return item.Id;
    }

    private async Task<Guid> SeedErrorLogAsync(
        Guid userId,
        string symptom,
        string? rootCauseMd,
        string? fixMd,
        Guid? itemId,
        int rowVersion,
        DateTimeOffset updatedAt,
        DateTimeOffset? deletedAt = null,
        string[]? tagNames = null)
    {
        await using var db = database.CreateContext();
        var log = new ErrorLog
        {
            UserId = userId,
            Symptom = symptom,
            RootCauseMd = rootCauseMd,
            FixMd = fixMd,
            ItemId = itemId,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        db.ErrorLogs.Add(log);
        if (tagNames is { Length: > 0 })
        {
            foreach (var name in tagNames)
            {
                var existing = await db.Tags.FirstOrDefaultAsync(t => t.UserId == userId && t.Name == name, Ct);
                if (existing is null)
                {
                    existing = new Tag { UserId = userId, Name = name, CreatedAt = updatedAt };
                    db.Tags.Add(existing);
                }

                db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = log.Id, TagId = existing.Id });
            }
        }

        await db.SaveChangesAsync(Ct);
        return log.Id;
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

    private WebApplicationFactory<Program> CreateThrowingBodyHost(Action onRead) =>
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
                services.AddSingleton<IStartupFilter>(new Throwing413BodyStartupFilter(onRead));
            });
        });

    public sealed class ErrorLogHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class PauseAfterForShareInterceptor : DbCommandInterceptor
    {
        private int _armed;

        public TaskCompletionSource Entered { get; private set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        private TaskCompletionSource _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Arm()
        {
            Entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Interlocked.Exchange(ref _armed, 1);
        }

        public void Release() => _gate.TrySetResult();

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("items", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("FOR SHARE", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _armed, 0, 1) == 1)
            {
                Entered.TrySetResult();
                await _gate.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
            }

            return await base.ReaderExecutedAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class PauseAfterErrorLogLockInterceptor : DbCommandInterceptor
    {
        private int _armed;

        public TaskCompletionSource Entered { get; private set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        private TaskCompletionSource _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Arm()
        {
            Entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Interlocked.Exchange(ref _armed, 1);
        }

        public void Release() => _gate.TrySetResult();

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM error_logs", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("FOR NO KEY UPDATE", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _armed, 0, 1) == 1)
            {
                Entered.TrySetResult();
                await _gate.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
            }

            return await base.ReaderExecutedAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class ErrorLogSqlSpyInterceptor : DbCommandInterceptor
    {
        private int _updateCount;

        public int UpdateErrorLogsCount => Volatile.Read(ref _updateCount);

        public void Reset() => Interlocked.Exchange(ref _updateCount, 0);

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("UPDATE error_logs", StringComparison.OrdinalIgnoreCase))
            {
                Interlocked.Increment(ref _updateCount);
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class FailActivityLogInsertInterceptor : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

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

    private sealed class ChunkedUtf8JsonContent : HttpContent
    {
        private readonly byte[] _bytes;

        public ChunkedUtf8JsonContent(string json)
        {
            _bytes = Encoding.UTF8.GetBytes(json);
            Headers.ContentType = new MediaTypeHeaderValue("application/json") { CharSet = "utf-8" };
        }

        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(_bytes, 0, _bytes.Length);

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }

    private sealed class Throwing413BodyStartupFilter(Action onRead) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, rest) =>
            {
                if (context.Request.Path.StartsWithSegments("/api/error-logs")
                    && (HttpMethods.IsPost(context.Request.Method) || HttpMethods.IsPut(context.Request.Method)))
                {
                    context.Request.ContentLength = null;
                    context.Request.Body = new Throwing413Stream(onRead);
                }

                return rest(context);
            });

            next(app);
        };
    }

    private sealed class Throwing413Stream(Action onRead) : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override void Flush() => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override int Read(byte[] buffer, int offset, int count) => ThrowTooLarge();

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            Task.FromResult(ThrowTooLarge());

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            ValueTask.FromResult(ThrowTooLarge());

        private int ThrowTooLarge()
        {
            onRead();
            throw new BadHttpRequestException("Request body too large.", StatusCodes.Status413PayloadTooLarge);
        }
    }
}
