using System.Collections.Concurrent;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.ErrorLogs;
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

// FR-04, BR-19, BR-25, BR-31, NFR-07, TC-22, TC-82, TC-191.
public sealed class ErrorLogSearchTests : IClassFixture<ErrorLogSearchTests.ErrorLogSearchHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly ErrorLogSearchHost host;

    public ErrorLogSearchTests(ErrorLogSearchHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC22_TC82_Tim_khong_dau_nhieu_tu_khop_het_loc_tag_bo_thung_rac_va_nguoi_khac()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var id1 = await SeedErrorLogAsync(userA.Id, "Lỗi CORS khi gọi API", "Thiếu header trên máy chủ", "Cấu hình policy", null, BaseTime, tagNames: ["cors", "aspnet"]);
        var id2 = await SeedErrorLogAsync(userA.Id, "Chặn yêu cầu chéo", "Trình duyệt chặn CORS Docker", "Bật AllowOrigins", null, BaseTime.AddMinutes(1), tagNames: ["cors"]);
        await SeedErrorLogAsync(userA.Id, "Lỗi CORS đã xóa", "cors", "fix", null, BaseTime.AddMinutes(2), deletedAt: BaseTime.AddMinutes(3), tagNames: ["cors"]);
        await SeedErrorLogAsync(userB.Id, "Lỗi CORS của B", "cors", "fix", null, BaseTime.AddMinutes(4), tagNames: ["cors"]);
        var idCSharp = await SeedErrorLogAsync(userA.Id, "Lỗi cài C#", "Thiếu SDK", "Tải .NET", null, BaseTime.AddMinutes(5), tagNames: ["dotnet"]);

        // Lọc theo tag cors + từ khóa CORS -> đúng 2 lỗi của A, bỏ thùng rác và B.
        var corsResult = await GetListAsync(tokenA, "/api/error-logs?tag=%20CORS%00%20&q=CORS");
        Assert.Equal([id2, id1], GetIds(corsResult));
        Assert.Equal(["aspnet", "cors"], corsResult.GetProperty("items")[1].GetProperty("tags").EnumerateArray().Select(x => x.GetString()!).ToArray());

        // Tìm không dấu trên cả 3 trường (symptom, root_cause_md, fix_md).
        var logsBefore = host.Logs.Lines.Count;
        Assert.Equal([id1], GetIds(await GetListAsync(tokenA, "/api/error-logs?q=may%20chu%20policy")));
        Assert.Equal([id1], GetIds(await GetListAsync(tokenA, $"/api/error-logs?q={Uri.EscapeDataString("CẤU HÌNH")}")));

        // Nhiều từ phải khớp tất cả; từ >= 2 ký tự khớp đầu từ; từ 1 ký tự khớp nguyên.
        Assert.Equal([id2], GetIds(await GetListAsync(tokenA, "/api/error-logs?q=cors%20dock")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, "/api/error-logs?q=cors%20dock%20policy")));
        Assert.Equal([idCSharp], GetIds(await GetListAsync(tokenA, $"/api/error-logs?q={Uri.EscapeDataString("C#")}")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/error-logs?q={Uri.EscapeDataString("#")}")));

        foreach (var special in new[] { "a & b", "(test", "foo:bar", "it's", "dock\0er" })
        {
            var body = await GetListAsync(tokenA, $"/api/error-logs?q={Uri.EscapeDataString(special)}");
            Assert.Equal(JsonValueKind.Array, body.GetProperty("items").ValueKind);
        }

        // Tag không tồn tại hoặc của người khác trả danh sách rỗng.
        var otherTagId = await SeedErrorLogAsync(userB.Id, "Lỗi riêng của B", null, null, null, BaseTime, tagNames: ["only-b"]);
        Assert.NotEqual(Guid.Empty, otherTagId);
        Assert.Empty(GetIds(await GetListAsync(tokenA, "/api/error-logs?tag=only-b")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, "/api/error-logs?tag=khong-co")));

        // NFR-07: không ghi từ khóa q hay tag vào log.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains("foo:bar", StringComparison.Ordinal)
            || line.Contains("it's", StringComparison.Ordinal)
            || line.Contains("only-b", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC191_Danh_sach_cat_200_ky_tu_khong_cat_doi_emoji_chi_tiet_tra_du()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var len200 = new string('a', 200);
        var len201 = new string('b', 201);
        var emojiEdge = new string('c', 199) + "😀" + "xyz";

        var id200 = await SeedErrorLogAsync(user.Id, len200, null, null, null, BaseTime);
        var id201 = await SeedErrorLogAsync(user.Id, len201, null, null, null, BaseTime.AddMinutes(1));
        var idEmoji = await SeedErrorLogAsync(user.Id, emojiEdge, null, null, null, BaseTime.AddMinutes(2));

        var items = (await GetListAsync(token, "/api/error-logs")).GetProperty("items");
        Assert.Equal(3, items.GetArrayLength());

        Assert.Equal(idEmoji, items[0].GetProperty("id").GetGuid());
        var listedEmoji = items[0].GetProperty("symptom").GetString()!;
        Assert.Equal(199, listedEmoji.Length);
        Assert.False(char.IsHighSurrogate(listedEmoji[^1]));

        Assert.Equal(id201, items[1].GetProperty("id").GetGuid());
        Assert.Equal(200, items[1].GetProperty("symptom").GetString()!.Length);

        Assert.Equal(id200, items[2].GetProperty("id").GetGuid());
        Assert.Equal(200, items[2].GetProperty("symptom").GetString()!.Length);

        // Chi tiết trả đầy đủ hiện tượng gốc.
        using var client = host.Api.CreateBffClient(clientIp: "10.22.1.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var detail201 = await (await client.GetAsync($"/api/error-logs/{id201}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
        var detailEmoji = await (await client.GetAsync($"/api/error-logs/{idEmoji}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(len201, detail201.GetProperty("symptom").GetString());
        Assert.Equal(emojiEdge, detailEmoji.GetProperty("symptom").GetString());
    }

    [Fact]
    public async Task Phan_trang_con_tro_trung_gio_micro_giay_loc_muc_va_bien_limit_1_50()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var itemA = await SeedItemAsync(userA.Id, "Mục của A");
        var trashedItem = await SeedItemAsync(userA.Id, "Mục đã xóa", deletedAt: BaseTime);
        var itemB = await SeedItemAsync(userB.Id, "Mục của B");

        var tieTime = BaseTime.AddMinutes(10);
        var t1 = Guid.Parse("01970000-0000-7000-8000-000000000001");
        var t2 = Guid.Parse("01970000-0000-7000-8000-000000000002");
        var t3 = Guid.Parse("01970000-0000-7000-8000-000000000003");
        var m1 = await SeedErrorLogWithIdAsync(Guid.Parse("01970000-0000-7000-8000-000000000004"), userA.Id, "M1", itemA, BaseTime.AddTicks(10));
        var m2 = await SeedErrorLogWithIdAsync(Guid.Parse("01970000-0000-7000-8000-000000000005"), userA.Id, "M2", null, BaseTime.AddTicks(20));
        await SeedErrorLogWithIdAsync(t1, userA.Id, "T1", null, tieTime);
        await SeedErrorLogWithIdAsync(t2, userA.Id, "T2", itemA, tieTime);
        await SeedErrorLogWithIdAsync(t3, userA.Id, "T3", null, tieTime);

        var collected = new List<Guid>();
        string? cursor = null;
        do
        {
            var url = cursor is null ? "/api/error-logs?limit=2" : $"/api/error-logs?limit=2&cursor={Uri.EscapeDataString(cursor)}";
            var page = await GetListAsync(tokenA, url);
            collected.AddRange(GetIds(page));
            cursor = page.GetProperty("nextCursor").ValueKind == JsonValueKind.Null ? null : page.GetProperty("nextCursor").GetString();
        }
        while (cursor is not null);

        Assert.Equal([t3, t2, t1, m2, m1], collected);

        // Lọc mục hợp lệ, mục của B, mục đã xóa.
        var filtered = (await GetListAsync(tokenA, $"/api/error-logs?itemId={itemA}")).GetProperty("items");
        Assert.Equal(2, filtered.GetArrayLength());
        Assert.Equal("Mục của A", filtered[0].GetProperty("itemTitle").GetString());
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/error-logs?itemId={itemB}")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/error-logs?itemId={trashedItem}")));

        // Biên limit 1, 20 mặc định, 50 OK vs 0, 51 -> 400.
        var userMany = await database.AddUserAsync(Ct);
        var tokenMany = await CreateAccessTokenAsync(userMany.Id);
        for (var i = 0; i < 55; i++)
        {
            await SeedErrorLogAsync(userMany.Id, $"E {i}", null, null, null, BaseTime.AddSeconds(i));
        }

        var def = await GetListAsync(tokenMany, "/api/error-logs");
        Assert.Equal(20, def.GetProperty("items").GetArrayLength());
        Assert.NotEqual(JsonValueKind.Null, def.GetProperty("nextCursor").ValueKind);
        Assert.Equal(1, (await GetListAsync(tokenMany, "/api/error-logs?limit=1")).GetProperty("items").GetArrayLength());
        Assert.Equal(50, (await GetListAsync(tokenMany, "/api/error-logs?limit=50")).GetProperty("items").GetArrayLength());

        // Biên q 200 OK, tag 30 OK vs quá dài/sai tham số -> 400.
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/error-logs?q={new string('a', 200)}")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/error-logs?tag={new string('t', 30)}")));

        using var client = host.Api.CreateBffClient(clientIp: "10.22.2.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
        foreach (var badUrl in new[]
                 {
                     "/api/error-logs?limit=0",
                     "/api/error-logs?limit=51",
                     "/api/error-logs?limit=abc",
                     "/api/error-logs?cursor=hong!!!",
                     "/api/error-logs?itemId=khong-phai-uuid",
                     $"/api/error-logs?q={new string('q', 201)}",
                     $"/api/error-logs?tag={new string('t', 31)}",
                 })
        {
            await ProblemAssert.IsAsync(await client.GetAsync(badUrl, Ct), HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    [Fact]
    public async Task Danh_sach_1_so_voi_20_ban_ghi_so_cau_SQL_bang_nhau()
    {
        var spy = new SqlSpyInterceptor();
        await using var customApi = CreateCustomHost(spy);

        var user1 = await database.AddUserAsync(Ct);
        var user20 = await database.AddUserAsync(Ct);
        var token1 = await CreateAccessTokenAsync(user1.Id);
        var token20 = await CreateAccessTokenAsync(user20.Id);

        var item1 = await SeedItemAsync(user1.Id, "Mục 1");
        await SeedErrorLogAsync(user1.Id, "Lỗi 1", "RC", "Fix", item1, BaseTime, tagNames: ["cors"]);

        for (var i = 0; i < 20; i++)
        {
            var item = await SeedItemAsync(user20.Id, $"Mục {i}");
            await SeedErrorLogAsync(user20.Id, $"Lỗi {i}", "RC dài", "Fix dài", item, BaseTime.AddSeconds(i), tagNames: [$"t-{i % 5}", "common"]);
        }

        int count1;
        using (var c1 = customApi.CreateBffClient(clientIp: "10.22.3.1"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token1);
            spy.Reset();
            using var res = await c1.GetAsync("/api/error-logs", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            count1 = spy.Count;
        }

        int count20;
        List<string> sqls20;
        using (var c20 = customApi.CreateBffClient(clientIp: "10.22.3.2"))
        {
            c20.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token20);
            spy.Reset();
            using var res = await c20.GetAsync("/api/error-logs", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            count20 = spy.Count;
            sqls20 = [.. spy.Queries];
        }

        Assert.True(count1 > 0, "Phải ghi nhận câu SQL truy vấn danh sách lỗi.");
        Assert.Equal(count1, count20);
        Assert.Contains(sqls20, sql => sql.Contains("left(e.symptom", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(sqls20, sql =>
            sql.Contains("root_cause_md", StringComparison.OrdinalIgnoreCase)
            || sql.Contains("fix_md", StringComparison.OrdinalIgnoreCase));
    }

    private static Guid[] GetIds(JsonElement listBody) =>
        [.. listBody.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("id").GetGuid())];

    private async Task<JsonElement> GetListAsync(string token, string url)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.22.0.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await client.GetAsync(url, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "ErrorLogSearchTest/1.0", IPAddress.Parse("10.22.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<Guid> SeedItemAsync(Guid userId, string title, DateTimeOffset? deletedAt = null)
    {
        await using var db = database.CreateContext();
        var roadmap = new Roadmap { UserId = userId, Title = "R", CreatedAt = BaseTime, UpdatedAt = BaseTime };
        var week = new Week { UserId = userId, RoadmapId = roadmap.Id, Position = 1, CreatedAt = BaseTime, UpdatedAt = BaseTime };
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

    private async Task<Guid> SeedErrorLogWithIdAsync(Guid id, Guid userId, string symptom, Guid? itemId, DateTimeOffset updatedAt)
    {
        await using var db = database.CreateContext();
        db.ErrorLogs.Add(new ErrorLog
        {
            Id = id,
            UserId = userId,
            Symptom = symptom,
            ItemId = itemId,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        });
        await db.SaveChangesAsync(Ct);
        return id;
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

    public sealed class ErrorLogSearchHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class SqlSpyInterceptor : DbCommandInterceptor
    {
        private readonly ConcurrentQueue<string> _queries = new();

        public int Count => _queries.Count;

        public IEnumerable<string> Queries => _queries;

        public void Reset() => _queries.Clear();

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            var sql = command.CommandText;
            if (sql.Contains("error_logs", StringComparison.OrdinalIgnoreCase)
                || sql.Contains("tags", StringComparison.OrdinalIgnoreCase)
                || sql.Contains("items", StringComparison.OrdinalIgnoreCase))
            {
                _queries.Enqueue(sql);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }
}
