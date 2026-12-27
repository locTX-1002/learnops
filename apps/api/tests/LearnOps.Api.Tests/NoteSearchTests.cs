using System.Collections.Concurrent;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Notes;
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

// FR-05, BR-19, BR-25, BR-34, NFR-07, TC-28, TC-82, TC-90, TC-173, TC-174, TC-177.
public sealed class NoteSearchTests : IClassFixture<NoteSearchTests.NoteSearchHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly NoteSearchHost host;

    public NoteSearchTests(NoteSearchHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC28_Tim_ghi_chu_bo_thung_rac_va_cua_nguoi_khac()
    {
        // Đổi bỏ lọc user_id hoặc bỏ lọc deleted_at IS NULL khi tìm kiếm thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var id1 = await SeedNoteAsync(userA.Id, "Docker 1", "Cơ bản", null, BaseTime);
        var id2 = await SeedNoteAsync(userA.Id, "Khác", "Lệnh docker run", null, BaseTime.AddMinutes(1));
        await SeedNoteAsync(userA.Id, "Docker đã xóa", "docker", null, BaseTime.AddMinutes(2), deletedAt: BaseTime.AddMinutes(3));
        await SeedNoteAsync(userB.Id, "Docker của B", "docker", null, BaseTime.AddMinutes(4));

        var items = (await GetListAsync(tokenA, "/api/notes?q=docker")).GetProperty("items");
        Assert.Equal(2, items.GetArrayLength());
        Assert.Equal([id2, id1], [items[0].GetProperty("id").GetGuid(), items[1].GetProperty("id").GetGuid()]);
    }

    [Fact]
    public async Task TC82_Tim_ghi_chu_khong_dau_khong_phan_biet_hoa_thuong()
    {
        // Đổi bỏ immutable_unaccent hoặc phân biệt hoa thường khi tìm thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "Ghi chú về Docker", "Nội dung", null, BaseTime);

        foreach (var q in new[] { "ghi chu", "GHI CHÚ", "docker" })
        {
            var items = (await GetListAsync(token, $"/api/notes?q={Uri.EscapeDataString(q)}")).GetProperty("items");
            var match = Assert.Single(items.EnumerateArray());
            Assert.Equal(noteId, match.GetProperty("id").GetGuid());
        }
    }

    [Fact]
    public async Task TC174_Tim_khop_dau_tu_tu_mot_ky_tu_khop_nguyen_ky_hieu_khong_loi_500()
    {
        // Đổi bỏ :* cho từ >= 2 ký tự, thêm :* cho từ 1 ký tự, hoặc ghép thẳng q vào tsquery thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteDocker = await SeedNoteAsync(user.Id, "Docker, node.js", "Triển khai", null, BaseTime);
        var noteCSharp = await SeedNoteAsync(user.Id, "Cách cài C#", "Cài SDK", null, BaseTime.AddMinutes(1));
        await SeedNoteAsync(user.Id, "Cách cài Go", "Ngôn ngữ hệ thống", null, BaseTime.AddMinutes(2));

        var logsBefore = host.Logs.Lines.Count;

        Assert.Equal([noteDocker], GetIds(await GetListAsync(token, "/api/notes?q=dock")));
        Assert.Equal([noteDocker], GetIds(await GetListAsync(token, "/api/notes?q=node")));
        Assert.Equal([noteCSharp], GetIds(await GetListAsync(token, $"/api/notes?q={Uri.EscapeDataString("C#")}")));
        Assert.Empty(GetIds(await GetListAsync(token, $"/api/notes?q={Uri.EscapeDataString("#")}")));

        foreach (var special in new[] { "a & b", "(test", "foo:bar", "it's" })
        {
            var body = await GetListAsync(token, $"/api/notes?q={Uri.EscapeDataString(special)}");
            Assert.Equal(JsonValueKind.Array, body.GetProperty("items").ValueKind);
        }

        // NFR-07: không ghi từ khóa q vào log ứng dụng.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains("foo:bar", StringComparison.Ordinal) || line.Contains("it's", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC90_DisplayTitle_dong_trong_markdown_dong_180KB_ghi_chu_trong_va_co_tieu_de()
    {
        // Đổi không bỏ dòng trống đầu, không bỏ cú pháp markdown hoặc làm vỡ dòng 180 KB thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var idWithTitle = await SeedNoteAsync(user.Id, "Có tiêu đề", "Nội dung **chính**", null, BaseTime.AddMinutes(4));
        var idMarkdown = await SeedNoteAsync(user.Id, null, "\r\n  # Tiêu đề Markdown\nNội dung **đậm**", null, BaseTime.AddMinutes(3));
        var idLong = await SeedNoteAsync(user.Id, null, new string('d', 180 * 1024), null, BaseTime.AddMinutes(2));
        var idEmpty = await SeedNoteAsync(user.Id, null, "   \r\n\t", null, BaseTime.AddMinutes(1));

        var items = (await GetListAsync(token, "/api/notes")).GetProperty("items");
        Assert.Equal(4, items.GetArrayLength());

        Assert.Equal(idWithTitle, items[0].GetProperty("id").GetGuid());
        Assert.Equal("Có tiêu đề", items[0].GetProperty("displayTitle").GetString());
        Assert.True(items[0].GetProperty("hasTitle").GetBoolean());
        Assert.Equal("Nội dung chính", items[0].GetProperty("excerpt").GetString());

        Assert.Equal(idMarkdown, items[1].GetProperty("id").GetGuid());
        Assert.Equal("Tiêu đề Markdown", items[1].GetProperty("displayTitle").GetString());
        Assert.False(items[1].GetProperty("hasTitle").GetBoolean());
        Assert.Equal("Nội dung đậm", items[1].GetProperty("excerpt").GetString());

        Assert.Equal(idLong, items[2].GetProperty("id").GetGuid());
        Assert.Equal(200, items[2].GetProperty("displayTitle").GetString()!.Length);
        Assert.False(items[2].GetProperty("hasTitle").GetBoolean());

        Assert.Equal(idEmpty, items[3].GetProperty("id").GetGuid());
        Assert.Equal("", items[3].GetProperty("displayTitle").GetString());
        Assert.False(items[3].GetProperty("hasTitle").GetBoolean());
        Assert.Equal("", items[3].GetProperty("excerpt").GetString());
    }

    [Fact]
    public async Task TC173_Phan_trang_con_tro_trung_gio_micro_giay_tham_so_sai_va_loc_muc()
    {
        // Đổi so con trỏ chỉ theo updated_at (bỏ id), làm mất micro giây, hoặc lộ mục người khác thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var itemA = await SeedItemAsync(userA.Id, "Mục của A");
        var trashedItem = await SeedItemAsync(userA.Id, "Mục đã xóa", deletedAt: BaseTime);
        var itemB = await SeedItemAsync(userB.Id, "Mục của B");

        var tieTime = BaseTime.AddMinutes(10);
        var t1 = Guid.Parse("01960000-0000-7000-8000-000000000001");
        var t2 = Guid.Parse("01960000-0000-7000-8000-000000000002");
        var t3 = Guid.Parse("01960000-0000-7000-8000-000000000003");
        var microOlder = await SeedNoteWithIdAsync(Guid.Parse("01960000-0000-7000-8000-000000000004"), userA.Id, "M1", "nd", itemA, BaseTime.AddTicks(10));
        var microNewer = await SeedNoteWithIdAsync(Guid.Parse("01960000-0000-7000-8000-000000000005"), userA.Id, "M2", "nd", null, BaseTime.AddTicks(20));
        await SeedNoteWithIdAsync(t1, userA.Id, "T1", "nd", null, tieTime);
        await SeedNoteWithIdAsync(t2, userA.Id, "T2", "nd", itemA, tieTime);
        await SeedNoteWithIdAsync(t3, userA.Id, "T3", "nd", null, tieTime);

        var collected = new List<Guid>();
        string? cursor = null;
        do
        {
            var url = cursor is null ? "/api/notes?limit=2" : $"/api/notes?limit=2&cursor={Uri.EscapeDataString(cursor)}";
            var page = await GetListAsync(tokenA, url);
            collected.AddRange(GetIds(page));
            cursor = page.GetProperty("nextCursor").ValueKind == JsonValueKind.Null ? null : page.GetProperty("nextCursor").GetString();
        }
        while (cursor is not null);

        Assert.Equal([t3, t2, t1, microNewer, microOlder], collected);

        // Lọc theo mục hợp lệ của A trả đúng ghi chú kèm itemTitle.
        var filtered = (await GetListAsync(tokenA, $"/api/notes?itemId={itemA}")).GetProperty("items");
        Assert.Equal(2, filtered.GetArrayLength());
        Assert.Equal("Mục của A", filtered[0].GetProperty("itemTitle").GetString());

        // Lọc theo mục của B và mục trong thùng rác trả 200 rỗng.
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/notes?itemId={itemB}")));
        Assert.Empty(GetIds(await GetListAsync(tokenA, $"/api/notes?itemId={trashedItem}")));

        // Các tham số sai phải trả 400 validation_failed.
        using var client = host.Api.CreateBffClient(clientIp: "10.12.1.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
        foreach (var badUrl in new[]
        {
            "/api/notes?limit=0",
            "/api/notes?limit=51",
            "/api/notes?limit=abc",
            "/api/notes?cursor=hong!!!",
            "/api/notes?itemId=khong-phai-uuid",
            $"/api/notes?q={new string('q', 201)}",
        })
        {
            await ProblemAssert.IsAsync(await client.GetAsync(badUrl, Ct), HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    [Fact]
    public async Task TC177_Tu_khoa_chua_NUL_duoc_lam_sach_va_khong_loi_500()
    {
        // Đổi bỏ lọc \0 ở từ khóa q thì tìm sai hoặc gây lỗi 500 trên Postgres.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var id = await SeedNoteAsync(user.Id, "Docker", "Nội dung", null, BaseTime);

        Assert.Equal([id], GetIds(await GetListAsync(token, "/api/notes?q=dock%00er")));
        Assert.Equal([id], GetIds(await GetListAsync(token, "/api/notes?q=%00")));
    }

    [Fact]
    public async Task Bien_limit_1_50_mac_dinh_20_va_0_51_tra_400()
    {
        // Đổi default limit khác 20 hoặc sai biên 1/50 thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        for (var i = 0; i < 55; i++)
        {
            await SeedNoteAsync(user.Id, $"Ghi chú {i}", "nd", null, BaseTime.AddSeconds(i));
        }

        var def = await GetListAsync(token, "/api/notes");
        Assert.Equal(20, def.GetProperty("items").GetArrayLength());
        Assert.NotEqual(JsonValueKind.Null, def.GetProperty("nextCursor").ValueKind);

        Assert.Equal(1, (await GetListAsync(token, "/api/notes?limit=1")).GetProperty("items").GetArrayLength());
        Assert.Equal(50, (await GetListAsync(token, "/api/notes?limit=50")).GetProperty("items").GetArrayLength());

        using var client = host.Api.CreateBffClient(clientIp: "10.12.2.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        await ProblemAssert.IsAsync(await client.GetAsync("/api/notes?limit=0", Ct), HttpStatusCode.BadRequest, "validation_failed");
        await ProblemAssert.IsAsync(await client.GetAsync("/api/notes?limit=51", Ct), HttpStatusCode.BadRequest, "validation_failed");
    }

    [Fact]
    public async Task Bien_tu_khoa_q_200_khoang_trang_va_201_tra_400()
    {
        // Đổi ngưỡng q khác 200 hoặc coi khoảng trắng là từ khóa tìm rỗng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var id = await SeedNoteAsync(user.Id, "Ghi chú", "nd", null, BaseTime);

        Assert.Equal([id], GetIds(await GetListAsync(token, "/api/notes?q=%20%20%20")));
        Assert.Empty(GetIds(await GetListAsync(token, $"/api/notes?q={new string('a', 200)}")));

        using var client = host.Api.CreateBffClient(clientIp: "10.12.3.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        await ProblemAssert.IsAsync(await client.GetAsync($"/api/notes?q={new string('a', 201)}", Ct), HttpStatusCode.BadRequest, "validation_failed");
    }

    [Fact]
    public async Task Danh_sach_khong_N_cong_1_va_khong_chon_ca_cot_content_md()
    {
        // Đổi truy vấn sang lấy tên mục từng dòng (N+1) hoặc SELECT n.content_md nguyên cột thì đỏ.
        var spy = new SqlSpyInterceptor();
        await using var customApi = CreateCustomHost(spy);

        var user1 = await database.AddUserAsync(Ct);
        var user20 = await database.AddUserAsync(Ct);
        var token1 = await CreateAccessTokenAsync(user1.Id);
        var token20 = await CreateAccessTokenAsync(user20.Id);

        var item1 = await SeedItemAsync(user1.Id, "Mục 1");
        await SeedNoteAsync(user1.Id, "Ghi chú 1", "Nội dung 1", item1, BaseTime);

        for (var i = 0; i < 20; i++)
        {
            var item = await SeedItemAsync(user20.Id, $"Mục {i}");
            await SeedNoteAsync(user20.Id, $"Ghi chú {i}", "Nội dung dài", item, BaseTime.AddSeconds(i));
        }

        int count1;
        using (var c1 = customApi.CreateBffClient(clientIp: "10.12.4.1"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token1);
            spy.Reset();
            using var res = await c1.GetAsync("/api/notes", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            count1 = spy.Count;
        }

        int count20;
        List<string> sqls20;
        using (var c20 = customApi.CreateBffClient(clientIp: "10.12.4.2"))
        {
            c20.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token20);
            spy.Reset();
            using var res = await c20.GetAsync("/api/notes", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            count20 = spy.Count;
            sqls20 = [.. spy.Queries];
        }

        Assert.True(count1 > 0, "Phải ghi nhận câu SQL truy vấn danh sách ghi chú.");
        Assert.Equal(count1, count20);
        Assert.Contains(sqls20, sql => sql.Contains("left(ltrim(", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(sqls20, sql =>
            sql.Contains("content_md", StringComparison.OrdinalIgnoreCase)
            && !sql.Contains("left(ltrim(", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Tim_nhieu_tu_phai_khop_tat_ca()
    {
        // Đổi ' & ' thành ' | ' trong tsquery thì ghi chú chỉ có 1 từ vẫn lọt vào kết quả và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        await SeedNoteAsync(user.Id, "Docker cơ bản", "Container trên Linux", null, BaseTime);
        await SeedNoteAsync(user.Id, "Windows Terminal", "Tối ưu shell", null, BaseTime.AddMinutes(1));
        var bothTitle = await SeedNoteAsync(user.Id, "Docker trên Windows", "Thiết lập WSL 2", null, BaseTime.AddMinutes(2));
        var bothSplit = await SeedNoteAsync(user.Id, "Hướng dẫn Docker", "Chạy trên Windows", null, BaseTime.AddMinutes(3));

        Assert.Equal([bothSplit, bothTitle], GetIds(await GetListAsync(token, "/api/notes?q=dock%20win")));
        Assert.Empty(GetIds(await GetListAsync(token, "/api/notes?q=docker%20linux%20windows")));
    }

    [Fact]
    public async Task Loc_theo_muc_thuoc_tuan_hoac_lo_trinh_da_xoa_tra_rong_va_an_itemTitle()
    {
        // Đổi bỏ kiểm deleted_at của tuần/lộ trình cha trong ItemReferenceLookup thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var inTrashedWeek = await SeedItemAsync(user.Id, "Mục tuần đã xóa", weekDeletedAt: BaseTime);
        var inTrashedRoadmap = await SeedItemAsync(user.Id, "Mục lộ trình đã xóa", roadmapDeletedAt: BaseTime);

        var noteInWeek = await SeedNoteAsync(user.Id, "Ghi chú tuần xóa", "ND", inTrashedWeek, BaseTime);
        var noteInRoadmap = await SeedNoteAsync(user.Id, "Ghi chú lộ trình xóa", "ND", inTrashedRoadmap, BaseTime.AddMinutes(1));

        Assert.Empty(GetIds(await GetListAsync(token, $"/api/notes?itemId={inTrashedWeek}")));
        Assert.Empty(GetIds(await GetListAsync(token, $"/api/notes?itemId={inTrashedRoadmap}")));

        var allItems = (await GetListAsync(token, "/api/notes")).GetProperty("items");
        Assert.Equal(2, allItems.GetArrayLength());
        Assert.Equal([noteInRoadmap, noteInWeek], [allItems[0].GetProperty("id").GetGuid(), allItems[1].GetProperty("id").GetGuid()]);
        Assert.Equal(JsonValueKind.Null, allItems[0].GetProperty("itemTitle").ValueKind);
        Assert.Equal(JsonValueKind.Null, allItems[1].GetProperty("itemTitle").ValueKind);
    }

    private static Guid[] GetIds(JsonElement listBody) =>
        [.. listBody.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("id").GetGuid())];

    private async Task<JsonElement> GetListAsync(string token, string url)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.12.0.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await client.GetAsync(url, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "NoteSearchTest/1.0", IPAddress.Parse("10.12.9.1"), Ct);
        return tokens.AccessToken;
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

    private async Task<Guid> SeedNoteAsync(
        Guid userId, string? title, string contentMd, Guid? itemId, DateTimeOffset updatedAt, DateTimeOffset? deletedAt = null)
    {
        var note = new Note
        {
            UserId = userId,
            Title = title,
            ContentMd = contentMd,
            ItemId = itemId,
            DeletedAt = deletedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        await using var db = database.CreateContext();
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);
        return note.Id;
    }

    private async Task<Guid> SeedNoteWithIdAsync(
        Guid id, Guid userId, string? title, string contentMd, Guid? itemId, DateTimeOffset updatedAt)
    {
        await using var db = database.CreateContext();
        db.Notes.Add(new Note
        {
            Id = id,
            UserId = userId,
            Title = title,
            ContentMd = contentMd,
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

    public sealed class NoteSearchHost(DatabaseFixture database) : IAsyncLifetime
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
            if (sql.Contains("notes", StringComparison.OrdinalIgnoreCase)
                || sql.Contains("items", StringComparison.OrdinalIgnoreCase))
            {
                _queries.Enqueue(sql);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }
}
