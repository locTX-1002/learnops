using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LearnOps.Api.Tests;

// FR-03, FR-04, BR-19, BR-34, NFR-02, TC-98, TC-170.
public sealed class ItemDetailTests : IClassFixture<ItemDetailTests.ItemDetailHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly ItemDetailHost host;

    public ItemDetailTests(ItemDetailHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC170_Chi_tiet_muc_tra_ghi_chu_va_loi_bo_thung_rac_va_nguoi_khac()
    {
        // Đổi thứ tự sắp xếp, không cắt hiện tượng lỗi còn 200 ký tự, làm vỡ emoji hoặc lọt thùng rác/người khác thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var (roadmapId, weekId, itemId) = await SeedItemTreeAsync(
            userA.Id,
            "Quan hệ một-nhiều",
            "Đọc docs EF Core",
            "https://learn.microsoft.com/ef/core",
            ItemStatus.InProgress,
            rowVersion: 3);

        var n1 = await SeedNoteAsync(userA.Id, itemId, "Ghi chú Docker", "nd", BaseTime.AddMinutes(2));
        var n2 = await SeedNoteAsync(userA.Id, itemId, null, "\n# Dòng đầu không tiêu đề\nChi tiết", BaseTime.AddMinutes(1));
        await SeedNoteAsync(userA.Id, itemId, "Trong thùng rác", "nd", BaseTime.AddMinutes(5), deletedAt: BaseTime.AddMinutes(6));
        await SeedNoteAsync(userB.Id, itemId, "Của người B", "nd", BaseTime.AddMinutes(7));

        var longSymptom = new string('a', 199) + "😀" + new string('b', 4800);
        var eOlder = await SeedErrorLogAsync(userA.Id, itemId, longSymptom, BaseTime.AddMinutes(1));
        var eNewer = await SeedErrorLogAsync(userA.Id, itemId, "FK lỗi khi migrate", BaseTime.AddMinutes(3));
        await SeedErrorLogAsync(userA.Id, itemId, "Lỗi đã xóa", BaseTime.AddMinutes(5), deletedAt: BaseTime.AddMinutes(6));
        await SeedErrorLogAsync(userB.Id, itemId, "Lỗi của B", BaseTime.AddMinutes(7));

        using var client = host.Api.CreateBffClient(clientIp: "10.13.0.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
        using var res = await client.GetAsync($"/api/items/{itemId}", Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(itemId, body.GetProperty("id").GetGuid());
        Assert.Equal(weekId, body.GetProperty("weekId").GetGuid());
        Assert.Equal(roadmapId, body.GetProperty("roadmapId").GetGuid());
        Assert.Equal("Quan hệ một-nhiều", body.GetProperty("title").GetString());
        Assert.Equal("Đọc docs EF Core", body.GetProperty("descriptionMd").GetString());
        Assert.Equal("https://learn.microsoft.com/ef/core", body.GetProperty("resourceUrl").GetString());
        Assert.Equal("in_progress", body.GetProperty("status").GetString());
        Assert.Equal(3, body.GetProperty("version").GetInt32());

        var notes = body.GetProperty("notes");
        Assert.Equal(2, notes.GetArrayLength());
        Assert.Equal(n1, notes[0].GetProperty("id").GetGuid());
        Assert.Equal("Ghi chú Docker", notes[0].GetProperty("displayTitle").GetString());
        Assert.Equal(n2, notes[1].GetProperty("id").GetGuid());
        Assert.Equal("Dòng đầu không tiêu đề", notes[1].GetProperty("displayTitle").GetString());

        var errors = body.GetProperty("errorLogs");
        Assert.Equal(2, errors.GetArrayLength());
        Assert.Equal(eNewer, errors[0].GetProperty("id").GetGuid());
        Assert.Equal("FK lỗi khi migrate", errors[0].GetProperty("symptom").GetString());
        Assert.Equal(eOlder, errors[1].GetProperty("id").GetGuid());
        var cutSymptom = errors[1].GetProperty("symptom").GetString()!;
        Assert.Equal(199, cutSymptom.Length);
        Assert.False(char.IsHighSurrogate(cutSymptom[^1]));
    }

    [Fact]
    public async Task Bai_hoc_chi_tra_20_ghi_chu_va_20_loi_moi_nhat()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var (_, _, itemId) = await SeedItemTreeAsync(user.Id, "Bài nhiều ghi chú", null, null, ItemStatus.Todo, 0);
        await SeedNoteAsync(user.Id, itemId, "Ghi chú 0", "nd", BaseTime);
        await SeedErrorLogAsync(user.Id, itemId, "Lỗi 0", BaseTime);
        for (var i = 1; i <= 20; i++)
        {
            await SeedNoteAsync(user.Id, itemId, $"Ghi chú {i}", "nd", BaseTime.AddMinutes(i));
            await SeedErrorLogAsync(user.Id, itemId, $"Lỗi {i}", BaseTime.AddMinutes(i));
        }

        using var client = host.Api.CreateBffClient(clientIp: "10.13.0.9");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var body = await client.GetFromJsonAsync<JsonElement>($"/api/items/{itemId}", Ct);

        // Cái cũ nhất (số 0) bị bỏ, cái mới nhất đứng đầu.
        var notes = body.GetProperty("notes").EnumerateArray().Select(n => n.GetProperty("displayTitle").GetString()).ToList();
        var errors = body.GetProperty("errorLogs").EnumerateArray().Select(e => e.GetProperty("symptom").GetString()).ToList();
        Assert.Equal(Enumerable.Range(1, 20).Reverse().Select(i => $"Ghi chú {i}"), notes);
        Assert.Equal(Enumerable.Range(1, 20).Reverse().Select(i => $"Lỗi {i}"), errors);
    }

    [Fact]
    public async Task TC98_Chi_tiet_muc_cua_nguoi_khac_trong_thung_rac_va_khong_co_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id, bỏ lọc tuần/lộ trình đã xóa hoặc trả lỗi khác nhau thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var (_, _, trashedItem) = await SeedItemTreeAsync(userA.Id, "Mục đã xóa", null, null, ItemStatus.Todo, 0, itemDeletedAt: BaseTime);
        var (_, _, inTrashedWeek) = await SeedItemTreeAsync(userA.Id, "Tuần đã xóa", null, null, ItemStatus.Todo, 0, weekDeletedAt: BaseTime);
        var (_, _, inTrashedRoadmap) = await SeedItemTreeAsync(userA.Id, "Lộ trình đã xóa", null, null, ItemStatus.Todo, 0, roadmapDeletedAt: BaseTime);
        var (_, _, otherItem) = await SeedItemTreeAsync(userB.Id, "Của B", null, null, ItemStatus.Todo, 0);

        using var client = host.Api.CreateBffClient(clientIp: "10.13.1.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);

        var baseline = await ProblemAssert.IsAsync(await client.GetAsync($"/api/items/{missingId}", Ct), HttpStatusCode.NotFound, "not_found");
        foreach (var id in new[] { trashedItem, inTrashedWeek, inTrashedRoadmap, otherItem })
        {
            var body = await ProblemAssert.IsAsync(await client.GetAsync($"/api/items/{id}", Ct), HttpStatusCode.NotFound, "not_found");
            Assert.Equal(baseline.GetProperty("title").GetString(), body.GetProperty("title").GetString());
            Assert.Equal(baseline.GetProperty("detail").GetString(), body.GetProperty("detail").GetString());
        }
    }

    [Fact]
    public async Task Chi_tiet_muc_tra_vi_tri_trong_lo_trinh_va_bai_tap_cuoi_tuan()
    {
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        Guid item1Id;
        Guid item2Id;
        Guid item3Id;
        Guid hw1Id;
        await using (var db = database.CreateContext())
        {
            var roadmap = new Roadmap { UserId = userA.Id, Title = "R", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var week1 = new Week { UserId = userA.Id, RoadmapId = roadmap.Id, Position = 1, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var week2 = new Week { UserId = userA.Id, RoadmapId = roadmap.Id, Position = 2, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var item1 = new Item { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week1.Id, Position = 1, Title = "Bài 1", Status = ItemStatus.Todo, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var item2 = new Item { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week1.Id, Position = 2, Title = "Bài 2", Status = ItemStatus.Todo, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var trashed = new Item { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week1.Id, Position = 3, Title = "Đã xóa", Status = ItemStatus.Todo, DeletedAt = BaseTime, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var otherRoadmap = new Roadmap { UserId = userB.Id, Title = "RB", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var otherWeek = new Week { UserId = userB.Id, RoadmapId = otherRoadmap.Id, Position = 1, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var otherUser = new Item { UserId = userB.Id, RoadmapId = otherRoadmap.Id, WeekId = otherWeek.Id, Position = 1, Title = "Của B", Status = ItemStatus.Todo, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var item3 = new Item { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week2.Id, Position = 1, Title = "Bài 3", Status = ItemStatus.Todo, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var hw1 = new Homework { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week1.Id, BriefMd = "Làm bài 1", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var hw2 = new Homework { UserId = userA.Id, RoadmapId = roadmap.Id, WeekId = week2.Id, BriefMd = "Làm bài 2", SubmittedAt = BaseTime, SubmissionUrl = "https://example.com/sub", CreatedAt = BaseTime, UpdatedAt = BaseTime };

            db.Roadmaps.AddRange(roadmap, otherRoadmap);
            db.Weeks.AddRange(week1, week2, otherWeek);
            db.Items.AddRange(item1, item2, trashed, otherUser, item3);
            db.Homeworks.AddRange(hw1, hw2);
            await db.SaveChangesAsync(Ct);

            item1Id = item1.Id;
            item2Id = item2.Id;
            item3Id = item3.Id;
            hw1Id = hw1.Id;
        }

        using var client = host.Api.CreateBffClient(clientIp: "10.13.3.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);

        var body1 = await (await client.GetAsync($"/api/items/{item1Id}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
        var place1 = body1.GetProperty("place");
        Assert.Equal(1, place1.GetProperty("weekPosition").GetInt32());
        Assert.Equal(1, place1.GetProperty("itemIndex").GetInt32());
        Assert.Equal(2, place1.GetProperty("weekItemCount").GetInt32());
        Assert.Equal(item2Id, place1.GetProperty("nextItemId").GetGuid());
        Assert.Equal("Bài 2", place1.GetProperty("nextItemTitle").GetString());
        Assert.Equal(JsonValueKind.Null, place1.GetProperty("weekHomeworkId").ValueKind);

        var body2 = await (await client.GetAsync($"/api/items/{item2Id}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
        var place2 = body2.GetProperty("place");
        Assert.Equal(1, place2.GetProperty("weekPosition").GetInt32());
        Assert.Equal(2, place2.GetProperty("itemIndex").GetInt32());
        Assert.Equal(2, place2.GetProperty("weekItemCount").GetInt32());
        Assert.Equal(item3Id, place2.GetProperty("nextItemId").GetGuid());
        Assert.Equal("Bài 3", place2.GetProperty("nextItemTitle").GetString());
        Assert.Equal(hw1Id, place2.GetProperty("weekHomeworkId").GetGuid());

        var body3 = await (await client.GetAsync($"/api/items/{item3Id}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
        var place3 = body3.GetProperty("place");
        Assert.Equal(2, place3.GetProperty("weekPosition").GetInt32());
        Assert.Equal(1, place3.GetProperty("itemIndex").GetInt32());
        Assert.Equal(1, place3.GetProperty("weekItemCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, place3.GetProperty("nextItemId").ValueKind);
        Assert.Equal(JsonValueKind.Null, place3.GetProperty("weekHomeworkId").ValueKind);
    }

    [Fact]
    public async Task Thieu_Bearer_chi_tiet_muc_tra_401()
    {
        // Đổi bỏ RequireAuthorization ở GET /api/items/{id} thì đỏ.
        using var client = host.Api.CreateBffClient(clientIp: "10.13.2.1");
        await ProblemAssert.IsAsync(await client.GetAsync($"/api/items/{Guid.CreateVersion7()}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "ItemDetailTest/1.0", IPAddress.Parse("10.13.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<(Guid RoadmapId, Guid WeekId, Guid ItemId)> SeedItemTreeAsync(
        Guid userId,
        string title,
        string? descriptionMd,
        string? resourceUrl,
        ItemStatus status,
        int rowVersion,
        DateTimeOffset? roadmapDeletedAt = null,
        DateTimeOffset? weekDeletedAt = null,
        DateTimeOffset? itemDeletedAt = null)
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
            DescriptionMd = descriptionMd,
            ResourceUrl = resourceUrl,
            Status = status,
            RowVersion = rowVersion,
            DeletedAt = itemDeletedAt,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        db.Roadmaps.Add(roadmap);
        db.Weeks.Add(week);
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        return (roadmap.Id, week.Id, item.Id);
    }

    private async Task<Guid> SeedNoteAsync(
        Guid userId, Guid itemId, string? title, string contentMd, DateTimeOffset updatedAt, DateTimeOffset? deletedAt = null)
    {
        var note = new Note
        {
            UserId = userId,
            ItemId = itemId,
            Title = title,
            ContentMd = contentMd,
            DeletedAt = deletedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        await using var db = database.CreateContext();
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);
        return note.Id;
    }

    private async Task<Guid> SeedErrorLogAsync(
        Guid userId, Guid itemId, string symptom, DateTimeOffset createdAt, DateTimeOffset? deletedAt = null)
    {
        var log = new ErrorLog
        {
            UserId = userId,
            ItemId = itemId,
            Symptom = symptom,
            DeletedAt = deletedAt,
            CreatedAt = createdAt,
            UpdatedAt = createdAt,
        };
        await using var db = database.CreateContext();
        db.ErrorLogs.Add(log);
        await db.SaveChangesAsync(Ct);
        return log.Id;
    }

    public sealed class ItemDetailHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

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
}
