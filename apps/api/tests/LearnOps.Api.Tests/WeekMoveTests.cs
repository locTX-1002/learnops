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

// FR-14, BR-19, BR-21, BR-23, BR-27, NFR-02, TC-98, TC-180, TC-190c.
public sealed class WeekMoveTests : IClassFixture<WeekMoveTests.WeekMoveHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly WeekMoveHost host;

    public WeekMoveTests(WeekMoveHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC180_Doi_thu_tu_tuan_khong_tang_phien_ban_tuan_va_du_lieu_sai()
    {
        // Đổi tăng row_version của tuần khi đánh số lại, sai biên position/structureVersion hoặc quên đẩy lộ trình lên đầu thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var r1 = await SeedRoadmapAsync(user.Id, "TC-180", BaseTime, structureVersion: 5);
        var r2 = await SeedRoadmapAsync(user.Id, "Mới hơn", BaseTime.AddSeconds(5), structureVersion: 0);
        var w1 = await SeedWeekAsync(user.Id, r1, position: 1, name: "Tuần 1", rowVersion: 2);
        var w2 = await SeedWeekAsync(user.Id, r1, position: 2, name: "Tuần 2", rowVersion: 3);
        var w3 = await SeedWeekAsync(user.Id, r1, position: 3, name: "Docker", rowVersion: 4);
        var trashed = await SeedWeekAsync(user.Id, r1, position: 2, name: "Đã xóa", rowVersion: 9, deletedAt: BaseTime);

        // (a) Chuyển tuần 3 ("Docker") lên vị trí 1.
        var t1 = BaseTime.AddMinutes(1);
        host.Clock.SetUtcNow(t1);
        using (var res = await PostMoveWeekAsync(token, w3, new { position = 1, structureVersion = 5 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(6, body.GetProperty("structureVersion").GetInt32());
            var weeks = body.GetProperty("weeks").EnumerateArray().ToList();
            Assert.Equal([w3, w1, w2], weeks.Select(w => w.GetProperty("id").GetGuid()).ToArray());
            Assert.Equal([1, 2, 3], weeks.Select(w => w.GetProperty("position").GetInt32()).ToArray());
        }

        // Lộ trình r1 phải đứng đầu danh sách lộ trình (trước r2).
        using (var listClient = host.Api.CreateBffClient(clientIp: "10.22.1.1"))
        {
            listClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var listRes = await listClient.GetAsync("/api/roadmaps", Ct);
            Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
            var body = await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            var ids = body.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("id").GetGuid()).ToArray();
            Assert.Equal([r1, r2], ids);
        }

        await using (var db = database.CreateContext())
        {
            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == r1, Ct);
            Assert.Equal(6, roadmap.StructureVersion);
            Assert.Equal(t1, roadmap.UpdatedAt);

            var weeks = await db.Weeks.AsNoTracking().Where(w => w.RoadmapId == r1).OrderBy(w => w.Position).ToListAsync(Ct);
            Assert.Equal((w3, 1, "Docker", 4, BaseTime), (weeks[0].Id, weeks[0].Position, weeks[0].Name, weeks[0].RowVersion, weeks[0].UpdatedAt));
            Assert.Equal((w1, 2, "Tuần 1", 2, BaseTime), (weeks[1].Id, weeks[1].Position, weeks[1].Name, weeks[1].RowVersion, weeks[1].UpdatedAt));
            Assert.Equal((w2, 3, "Tuần 2", 3, BaseTime), (weeks[2].Id, weeks[2].Position, weeks[2].Name, weeks[2].RowVersion, weeks[2].UpdatedAt));

            var trashedAfter = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == trashed, Ct);
            Assert.Equal((2, 9, BaseTime), (trashedAfter.Position, trashedAfter.RowVersion, trashedAfter.UpdatedAt));

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == w3, Ct);
            Assert.Equal(ActivityEntityType.Week, log.EntityType);
            Assert.Equal(ActivityAction.Moved, log.Action);
            Assert.Equal(r1, log.RoadmapId);
            Assert.Equal(t1, log.OccurredAt);
            using var beforeDoc = JsonDocument.Parse(log.Before!);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal(3, beforeDoc.RootElement.GetProperty("position").GetInt32());
            Assert.Equal(1, afterDoc.RootElement.GetProperty("position").GetInt32());
        }

        // (b) Chuyển tiếp "Docker" xuống vị trí 2 với structureVersion cũ (5) -> 409, thứ tự không đổi.
        using (var stale = await PostMoveWeekAsync(token, w3, new { position = 2, structureVersion = 5 }))
        {
            var body = await ProblemAssert.IsAsync(stale, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(6, body.GetProperty("currentVersion").GetInt32());
        }

        // (c) Đổi tên "Docker" với phiên bản cũ 4 -> 200 vì đổi thứ tự không tăng row_version của tuần.
        using (var renameClient = host.Api.CreateBffClient(clientIp: "10.22.1.2"))
        {
            renameClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var renameRes = await renameClient.PatchAsJsonAsync($"/api/weeks/{w3}", new { name = "Docker mới", version = 4 }, Ct);
            Assert.Equal(HttpStatusCode.OK, renameRes.StatusCode);
            var body = await renameRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(5, body.GetProperty("version").GetInt32());
        }

        // Chuyển xuống biên cuối position = n (3).
        using (var moveDown = await PostMoveWeekAsync(token, w3, new { position = 3, structureVersion = 6 }))
        {
            Assert.Equal(HttpStatusCode.OK, moveDown.StatusCode);
            var body = await moveDown.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(7, body.GetProperty("structureVersion").GetInt32());
            var weeks = body.GetProperty("weeks").EnumerateArray().ToList();
            Assert.Equal([w1, w2, w3], weeks.Select(w => w.GetProperty("id").GetGuid()).ToArray());
        }

        // Biên structureVersion = 0 hợp lệ trên lộ trình mới.
        var rZero = await SeedRoadmapAsync(user.Id, "Version 0", BaseTime, structureVersion: 0);
        var wz1 = await SeedWeekAsync(user.Id, rZero, position: 1, name: "A");
        var wz2 = await SeedWeekAsync(user.Id, rZero, position: 2, name: "B");
        using (var zeroVer = await PostMoveWeekAsync(token, wz2, new { position = 1, structureVersion = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, zeroVer.StatusCode);
            var body = await zeroVer.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal([wz2, wz1], body.GetProperty("weeks").EnumerateArray().Select(w => w.GetProperty("id").GetGuid()).ToArray());
        }

        // (d) Biên lỗi: position 0, -1, n + 1 (4); thiếu structureVersion; structureVersion -1.
        foreach (var badPayload in new object[]
        {
            new { position = 0, structureVersion = 7 },
            new { position = -1, structureVersion = 7 },
            new { position = 4, structureVersion = 7 },
            new { position = 1, structureVersion = -1 },
        })
        {
            using var res = await PostMoveWeekAsync(token, w1, badPayload);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var missingVer = await PostMoveWeekJsonAsync(token, w1, "{\"position\":2}"))
        {
            var body = await ProblemAssert.IsAsync(missingVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("structureVersion", out _));
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(7, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == r1, Ct)).StructureVersion);
            Assert.Equal(2, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == w3 && l.Action == ActivityAction.Moved, Ct));
        }
    }

    [Fact]
    public async Task TC190c_Chuyen_tuan_ve_dung_vi_tri_khong_ghi_DB_ke_ca_structureVersion_cu()
    {
        // Đổi kiểm structureVersion trước kiểm "không đổi gì" hoặc vẫn ghi DB/nhật ký thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var r = await SeedRoadmapAsync(user.Id, "TC-190c", BaseTime, structureVersion: 6);
        var w1 = await SeedWeekAsync(user.Id, r, position: 1, name: "T1");
        var w2 = await SeedWeekAsync(user.Id, r, position: 2, name: "T2");
        var w3 = await SeedWeekAsync(user.Id, r, position: 3, name: "T3");

        host.Clock.SetUtcNow(BaseTime.AddMinutes(5));
        foreach (var version in new[] { 6, 5 })
        {
            using var res = await PostMoveWeekAsync(token, w3, new { position = 3, structureVersion = version });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(6, body.GetProperty("structureVersion").GetInt32());
            var weeks = body.GetProperty("weeks").EnumerateArray().ToList();
            Assert.Equal([w1, w2, w3], weeks.Select(w => w.GetProperty("id").GetGuid()).ToArray());
        }

        await using var db = database.CreateContext();
        var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(x => x.Id == r, Ct);
        Assert.Equal((6, BaseTime), (roadmap.StructureVersion, roadmap.UpdatedAt));
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == r, Ct));
    }

    [Fact]
    public async Task TC98_Doi_thu_tu_tuan_khong_ton_tai_thung_rac_nguoi_khac_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id, bỏ lọc deleted_at, bỏ rollback khi ghi nhật ký lỗi hoặc bỏ khóa lộ trình thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var rTrashed = await SeedRoadmapAsync(userA.Id, "R xóa", BaseTime, deletedAt: BaseTime);
        var wInTrashedRoadmap = await SeedWeekAsync(userA.Id, rTrashed, position: 1, name: "Trong R xóa");
        var rA = await SeedRoadmapAsync(userA.Id, "R A", BaseTime, structureVersion: 2);
        var wTrashed = await SeedWeekAsync(userA.Id, rA, position: 1, name: "W xóa", deletedAt: BaseTime);
        var w1 = await SeedWeekAsync(userA.Id, rA, position: 1, name: "W1", rowVersion: 1);
        var w2 = await SeedWeekAsync(userA.Id, rA, position: 2, name: "W2", rowVersion: 2);
        var w3 = await SeedWeekAsync(userA.Id, rA, position: 3, name: "W3", rowVersion: 3);

        var rB = await SeedRoadmapAsync(userB.Id, "R B", BaseTime);
        var wB = await SeedWeekAsync(userB.Id, rB, position: 1, name: "W B");
        await SeedWeekAsync(userB.Id, rB, position: 2, name: "W B2");

        JsonElement first = default;
        foreach (var targetId in new[] { missingId, wTrashed, wInTrashedRoadmap, wB })
        {
            using var res = await PostMoveWeekAsync(tokenA, targetId, new { position = 2, structureVersion = 0 });
            var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            if (first.ValueKind == JsonValueKind.Undefined)
            {
                first = problem;
            }
            else
            {
                AssertSameProblemExceptTraceId(first, problem);
            }
        }

        using (var unauth = host.Api.CreateBffClient(clientIp: "10.22.2.1"))
        {
            using var res = await unauth.PostAsJsonAsync($"/api/weeks/{w1}/move", new { position = 2, structureVersion = 2 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        foreach (var bad in new[] { "null", "{", "", "{}" })
        {
            using var res = await PostMoveWeekJsonAsync(tokenA, w1, bad);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        // Lỗi ghi nhật ký phải rollback cả thứ tự tuần lẫn structure_version.
        var failLog = new FailActivityLogInsertInterceptor();
        await using (var customApi = CreateCustomHost(failLog))
        using (var client = customApi.CreateBffClient(clientIp: "10.22.3.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
            using var res = await client.PostAsJsonAsync($"/api/weeks/{w2}/move", new { position = 1, structureVersion = 2 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(failLog.Triggered, "Interceptor phải chặn ghi activity_logs.");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == wB, Ct)).Position);
            Assert.Equal(1, (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w1, Ct)).Position);
            Assert.Equal(2, (await db.Weeks.AsNoTracking().SingleAsync(w => w.Id == w2, Ct)).Position);
            var rStored = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == rA, Ct);
            Assert.Equal((2, BaseTime), (rStored.StructureVersion, rStored.UpdatedAt));
            Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == rA, Ct));
        }

        // Hai lần đổi thứ tự tuần đồng thời cùng structureVersion -> một 200, một 409 (chứng minh tất định qua interceptor).
        var pause = new PauseFirstActivityLogInterceptor();
        await using (var customApi = CreateCustomHost(pause))
        using (var client1 = customApi.CreateBffClient(clientIp: "10.22.4.1"))
        using (var client2 = host.Api.CreateBffClient(clientIp: "10.22.4.2"))
        {
            client1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            client2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);

            var task1 = client1.PostAsJsonAsync($"/api/weeks/{w3}/move", new { position = 1, structureVersion = 2 }, Ct);
            try
            {
                await pause.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
                Assert.True(pause.BlockingPid > 0, "Phải lấy được PID kết nối PostgreSQL đang giữ khóa.");
                // Dùng vị trí khác cả trước (3) lẫn sau task1 (1) để không rơi vào nhánh "không đổi gì" (TC-190c).
                var task2 = client2.PostAsJsonAsync($"/api/weeks/{w3}/move", new { position = 2, structureVersion = 2 }, Ct);
                var waited = await WaitForBlockedByPidAsync(database.ApiConnectionString, pause.BlockingPid, "roadmaps", task2, Ct);
                pause.Release();

                Assert.True(waited, "Request đổi thứ tự thứ hai phải chờ khóa dòng roadmaps.");
                using var res1 = await task1;
                using var res2 = await task2;

                Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
                var conflict = await ProblemAssert.IsAsync(res2, HttpStatusCode.Conflict, "version_conflict");
                Assert.Equal(3, conflict.GetProperty("currentVersion").GetInt32());
            }
            finally
            {
                pause.Release();
            }
        }
    }

    [Fact]
    public async Task Vi_tri_tuan_sai_tra_cau_bao_ve_tuan_ca_tieng_Viet_va_tieng_Anh()
    {
        // Đổi khóa lỗi từ week.position_invalid về item.position_invalid ở /api/weeks/{id}/move thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var r = await SeedRoadmapAsync(user.Id, "Câu báo vị trí tuần", BaseTime, structureVersion: 0);
        var w1 = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần 1");
        await SeedWeekAsync(user.Id, r, position: 2, name: "Tuần 2");

        foreach (var badPosition in new[] { 0, 3 })
        {
            using (var viRes = await PostMoveWeekAsync(token, w1, new { position = badPosition, structureVersion = 0 }, acceptLanguage: "vi"))
            {
                var viBody = await ProblemAssert.IsAsync(viRes, HttpStatusCode.BadRequest, "validation_failed");
                Assert.Equal("Vị trí tuần không hợp lệ.", viBody.GetProperty("errors").GetProperty("position")[0].GetString());
            }

            using (var enRes = await PostMoveWeekAsync(token, w1, new { position = badPosition, structureVersion = 0 }, acceptLanguage: "en"))
            {
                var enBody = await ProblemAssert.IsAsync(enRes, HttpStatusCode.BadRequest, "validation_failed");
                Assert.Equal("Week position is invalid.", enBody.GetProperty("errors").GetProperty("position")[0].GetString());
            }
        }
    }

    private static void AssertSameProblemExceptTraceId(JsonElement expected, JsonElement actual)
    {
        Assert.Equal(expected.GetProperty("status").GetInt32(), actual.GetProperty("status").GetInt32());
        Assert.Equal(expected.GetProperty("code").GetString(), actual.GetProperty("code").GetString());
        Assert.Equal(expected.GetProperty("title").GetString(), actual.GetProperty("title").GetString());
        Assert.Equal(expected.GetProperty("detail").GetString(), actual.GetProperty("detail").GetString());
    }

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
        var tokens = await sessions.CreateAsync(userId, "WeekMoveTest/1.0", IPAddress.Parse("10.22.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostMoveWeekAsync(string token, Guid weekId, object payload, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.22.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync($"/api/weeks/{weekId}/move", payload, Ct);
    }

    private async Task<HttpResponseMessage> PostMoveWeekJsonAsync(string token, Guid weekId, string rawJson)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.22.8.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsync($"/api/weeks/{weekId}/move", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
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

    public sealed class WeekMoveHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class PauseFirstActivityLogInterceptor : DbCommandInterceptor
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
            if (command.CommandText.Contains("INSERT INTO activity_logs", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _paused, 1, 0) == 0)
            {
                BlockingPid = command.Connection is NpgsqlConnection npgsql ? npgsql.ProcessID : 0;
                Entered.TrySetResult();
                await _release.Task;
            }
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
}
