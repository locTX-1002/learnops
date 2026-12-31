using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-18, BR-55 đến BR-59, NFR-02, TC-227 đến TC-229, TC-231 đến TC-233, TC-235.
public sealed class MultiCourseTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC227_Len_tau_khoa_dang_hoc_tra_lo_trinh_dang_co()
    {
        // Luôn tạo mới, quên học lại khi đang tạm dừng hoặc tính cả bản trong Thùng rác thì đỏ.
        var user = await AddAccountAsync();
        var first = await BoardAsync(user, "devops", HttpStatusCode.Created);
        Assert.Equal("devops", (await GetRoadmapAsync(first)).TemplateId);

        Advance(60);
        var before = await SnapshotAsync(user.Id);
        Assert.Equal(first, await BoardAsync(user, "devops", HttpStatusCode.OK));
        Assert.Equal(before, await SnapshotAsync(user.Id));

        await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{first}/pause");
        Assert.Equal(first, await BoardAsync(user, "devops", HttpStatusCode.OK));
        Assert.Null((await GetRoadmapAsync(first)).PausedAt);
        Assert.Equal(BaseTime, (await GetRoadmapAsync(first)).UpdatedAt);

        await DeleteAsync(user, $"/api/roadmaps/{first}");
        var trashed = await GetRoadmapAsync(first);
        var second = await BoardAsync(user, "devops", HttpStatusCode.Created);
        Assert.NotEqual(first, second);
        Assert.Equal(trashed.DeletedBatchId, (await GetRoadmapAsync(first)).DeletedBatchId);

        // Khóa khác của cùng người và cùng khóa của người khác không bị ảnh hưởng.
        await BoardAsync(user, "english", HttpStatusCode.Created);
        await BoardAsync(await AddAccountAsync(), "devops", HttpStatusCode.Created);
    }

    [Fact]
    public async Task TC227_Hai_yeu_cau_cung_luc_chi_tao_mot_lo_trinh()
    {
        // Bỏ khóa theo khóa học thì hai request chạy xong trước khi thấy chúng chờ nhau, test đỏ.
        var user = await AddAccountAsync();
        await using var conn = new NpgsqlConnection(Database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        await using var tx = await conn.BeginTransactionAsync(Ct);
        await using (var cmd = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@k, 0))", conn, tx))
        {
            cmd.Parameters.AddWithValue("k", $"course:{user.Id}:devops");
            await cmd.ExecuteNonQueryAsync(Ct);
        }

        var requests = Enumerable.Range(0, 2)
            .Select(_ => SendAsync(user, HttpMethod.Post, "/api/roadmaps/from-template", new { templateId = "devops" }))
            .ToArray();
        await WaitForBlockedAsync(conn.ProcessID, "pg_advisory_xact_lock", 2, requests);
        await tx.CommitAsync(Ct);

        var responses = await Task.WhenAll(requests);
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Created], responses.Select(r => r.StatusCode).Order());
        Assert.Single(await RoadmapsOfAsync(user));
        Array.ForEach(responses, r => r.Dispose());
    }

    [Fact]
    public async Task TC227_Co_lo_trinh_trung_tu_truoc_thi_mo_ban_sua_gan_nhat_dang_hoc()
    {
        // Mở nhầm bản cũ hơn hoặc bản đang tạm dừng thì đỏ.
        var user = await AddAccountAsync();
        await SeedCourseAsync(user, "Cũ", BaseTime.AddDays(-3), pausedAt: null);
        var latest = await SeedCourseAsync(user, "Mới", BaseTime.AddDays(-2), pausedAt: null);
        await SeedCourseAsync(user, "Tạm dừng", BaseTime.AddDays(-1), pausedAt: BaseTime);

        Assert.Equal(latest, await BoardAsync(user, "devops", HttpStatusCode.OK));
        Assert.Equal(3, (await RoadmapsOfAsync(user)).Count);
    }

    [Fact]
    public async Task TC228_Bat_dau_lai_tao_ban_moi_va_tam_dung_ban_cu()
    {
        var user = await AddAccountAsync();
        var old = await BoardAsync(user, "devops", HttpStatusCode.Created);
        var lesson = (await OutlineAsync(user, old)).GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("id").GetGuid();
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{lesson}", new { status = "done", version = 0 });
        var percent = (await ListedAsync(user, old)).GetProperty("percent").GetInt32();

        Advance(60);
        var restarted = await RestartAsync(user, old, HttpStatusCode.Created);
        Assert.NotEqual(old, restarted);
        Assert.Equal(BaseTime.AddSeconds(60), (await GetRoadmapAsync(old)).PausedAt);

        var oldRow = await ListedAsync(user, old);
        Assert.Equal(("paused", percent), (oldRow.GetProperty("status").GetString(), oldRow.GetProperty("percent").GetInt32()));
        var newRow = await ListedAsync(user, restarted);
        Assert.Equal(("studying", 0), (newRow.GetProperty("status").GetString(), newRow.GetProperty("percent").GetInt32()));
        Assert.Equal("devops", newRow.GetProperty("templateId").GetString());

        // Bấm hai lần: lần sau trả đúng bản vừa tạo, không đẻ thêm.
        Assert.Equal(restarted, await RestartAsync(user, old, HttpStatusCode.OK));
        Assert.Equal(2, (await RoadmapsOfAsync(user)).Count);

        // Bản cũ đang tạm dừng mà không còn bản nào đang học thì vẫn bắt đầu lại được.
        await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{restarted}/pause");
        await RestartAsync(user, old, HttpStatusCode.Created);
        Assert.Equal(3, (await RoadmapsOfAsync(user)).Count);
    }

    [Fact]
    public async Task TC228_Loi_giua_chung_thi_lo_trinh_cu_van_dang_hoc()
    {
        // Tách hai bước ra hai transaction thì lộ trình cũ bị tạm dừng oan, test đỏ.
        var user = await AddAccountAsync();
        var old = await BoardAsync(user, "devops", HttpStatusCode.Created);
        var before = await SnapshotAsync(user.Id);

        var interceptor = new FailItemInsert();
        await using var api = Host.Api.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor))));
        using var client = await ClientForAsync(api, user);
        using var res = await client.PostAsync($"/api/roadmaps/{old}/restart", null, Ct);
        await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
        Assert.True(interceptor.Triggered);
        Assert.Equal(before, await SnapshotAsync(user.Id));
    }

    [Fact]
    public async Task TC229_Bai_nen_hoc_tiep_theo_thu_tu_dang_lam_chua_lam_bai_tap()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A", "B", "C"], ["D"]);
        var homework = await OkAsync(user, HttpMethod.Post, $"/api/weeks/{tree.Weeks[0]}/homework",
            new { briefMd = "Đề", criteria = new[] { new { title = "Đạt" } } });
        var homeworkId = homework.GetProperty("id").GetGuid();

        Assert.Equal($"item {tree["A"]} A 1", await NextStepAsync(user, tree.RoadmapId));

        await SetStatusAsync(user, tree["A"], "done", 0);
        await SetStatusAsync(user, tree["C"], "in_progress", 0);
        Assert.Equal($"item {tree["C"]} C 1", await NextStepAsync(user, tree.RoadmapId));

        await SetStatusAsync(user, tree["C"], "done", 1);
        Assert.Equal($"item {tree["B"]} B 1", await NextStepAsync(user, tree.RoadmapId));

        await SetStatusAsync(user, tree["B"], "done", 0);
        Assert.Equal($"homework {homeworkId} - 1", await NextStepAsync(user, tree.RoadmapId));

        await OkAsync(user, HttpMethod.Patch,
            $"/api/homeworks/{homeworkId}/criteria/{homework.GetProperty("criteria")[0].GetProperty("id").GetGuid()}", new { isMet = true });
        await OkAsync(user, HttpMethod.Post, $"/api/homeworks/{homeworkId}/submit",
            new { submissionUrl = "https://github.com/a/b", version = 0 });
        Assert.Equal($"item {tree["D"]} D 2", await NextStepAsync(user, tree.RoadmapId));
        Assert.Equal("studying", (await ListedAsync(user, tree.RoadmapId)).GetProperty("status").GetString());

        await SetStatusAsync(user, tree["D"], "done", 0);
        Assert.Equal("-", await NextStepAsync(user, tree.RoadmapId));
        Assert.Equal("done", (await ListedAsync(user, tree.RoadmapId)).GetProperty("status").GetString());
        Assert.Equal("done", (await OutlineAsync(user, tree.RoadmapId)).GetProperty("status").GetString());

        var empty = await SeedTreeAsync(user.Id, "Trống", []);
        Assert.Equal("-", await NextStepAsync(user, empty.RoadmapId));
        Assert.Equal("studying", (await ListedAsync(user, empty.RoadmapId)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task TC229_Xong_het_muc_ma_chua_nop_bai_thi_chua_tinh_la_xong_khoa()
    {
        // Tính "đã xong" chỉ theo phần trăm thì đỏ (BR-58).
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"]);
        await OkAsync(user, HttpMethod.Post, $"/api/weeks/{tree.Weeks[0]}/homework",
            new { briefMd = "Đề", criteria = new[] { new { title = "Đạt" } } });
        await SetStatusAsync(user, tree["A"], "done", 0);

        var row = await ListedAsync(user, tree.RoadmapId);
        Assert.Equal((100, "studying"), (row.GetProperty("percent").GetInt32(), row.GetProperty("status").GetString()));
        Assert.Equal("studying", (await OutlineAsync(user, tree.RoadmapId)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task TC231_Tam_dung_va_hoc_tiep_khong_doi_tien_do_va_thu_tu()
    {
        // Đổi updated_at, ghi đè thời điểm tạm dừng hoặc vẫn hiện ở Tổng quan thì đỏ.
        var user = await AddAccountAsync();
        var a = await SeedTreeAsync(user.Id, "A", ["A1", "A2"]);
        await SetStatusAsync(user, a["A1"], "done", 0);
        Advance(1);
        var b = await SeedTreeAsync(user.Id, "B", ["B1"]);
        var order = await OrderAsync(user);
        var updatedAt = (await GetRoadmapAsync(a.RoadmapId)).UpdatedAt;

        Advance(60);
        var pausedAt = BaseTime.AddSeconds(61);
        var paused = await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{a.RoadmapId}/pause");
        Assert.Equal(pausedAt, paused.GetProperty("pausedAt").GetDateTimeOffset());
        Advance(60);
        var again = await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{a.RoadmapId}/pause");
        Assert.Equal(pausedAt, again.GetProperty("pausedAt").GetDateTimeOffset());

        var row = await ListedAsync(user, a.RoadmapId);
        Assert.Equal(("paused", 50), (row.GetProperty("status").GetString(), row.GetProperty("percent").GetInt32()));
        Assert.Equal("paused", (await OutlineAsync(user, a.RoadmapId)).GetProperty("status").GetString());
        Assert.Equal(order, await OrderAsync(user));
        Assert.Equal([b.RoadmapId], await DashboardAsync(user));

        // Tạm dừng không khóa bài.
        await SetStatusAsync(user, a["A2"], "in_progress", 0);

        var resumed = await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{a.RoadmapId}/resume");
        Assert.Equal(JsonValueKind.Null, resumed.GetProperty("pausedAt").ValueKind);
        await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{a.RoadmapId}/resume");
        Assert.Contains(a.RoadmapId, await DashboardAsync(user));
        Assert.NotEqual(updatedAt, (await GetRoadmapAsync(a.RoadmapId)).UpdatedAt); // do vừa sửa mục, không phải do tạm dừng

        var logs = (await GetLogsAsync(user.Id, "Updated")).Where(l => l.EntityId == a.RoadmapId).ToList();
        Assert.Equal(2, logs.Count);
        Assert.Contains("\"pausedAt\"", logs[0].After!, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TC232_Khoa_cua_nguoi_khac_tra_404_va_khong_doi_gi()
    {
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var roadmap = await BoardAsync(owner, "devops", HttpStatusCode.Created);
        var before = await SnapshotAsync(owner.Id);

        foreach (var action in new[] { "pause", "resume", "restart", "sync-content" })
        {
            await ProblemAsync(other, HttpMethod.Post, $"/api/roadmaps/{roadmap}/{action}", HttpStatusCode.NotFound, "not_found");
            await ProblemAsync(owner, HttpMethod.Post, $"/api/roadmaps/{Guid.NewGuid()}/{action}", HttpStatusCode.NotFound, "not_found");
            using var anonymous = Host.Api.CreateBffClient(clientIp: "10.27.0.4");
            using var res = await anonymous.PostAsync($"/api/roadmaps/{roadmap}/{action}", null, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        Assert.Equal(before, await SnapshotAsync(owner.Id));
        Assert.Empty(await RoadmapsOfAsync(other));

        // Lộ trình tự tạo không có khóa mẫu để bắt đầu lại.
        var own = await SeedTreeAsync(owner.Id, "Tự tạo", ["A"]);
        await ProblemAsync(owner, HttpMethod.Post, $"/api/roadmaps/{own.RoadmapId}/restart", HttpStatusCode.NotFound, "not_found");
        Assert.Null((await GetRoadmapAsync(own.RoadmapId)).PausedAt);
    }

    [Fact]
    public async Task TC233_Xem_thu_bai_theo_ngon_ngu_va_khong_tao_lo_trinh()
    {
        // Lệch một số thứ tự, thiếu mô tả hoặc trả sai ngôn ngữ thì đỏ.
        var user = await AddAccountAsync();
        var catalog = Host.Api.Services.GetRequiredService<RoadmapTemplateCatalog>();
        foreach (var language in new[] { UiLanguage.Vi, UiLanguage.En })
        {
            await using (var db = Database.CreateContext())
            {
                await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.UiLanguage, language), Ct);
            }

            Assert.True(catalog.TryGet(language, "devops", out var template));
            var secondWeek = template!.Weeks[1];
            var number = template.Weeks[0].Items.Count + 1;
            foreach (var (n, week, item) in new[]
            {
                (1, 1, template.Weeks[0].Items[0]),
                (number, 2, secondWeek.Items[0]),
                (template.ItemCount, template.WeekCount, template.Weeks[^1].Items[^1]),
            })
            {
                var lesson = await OkAsync(user, HttpMethod.Get, $"/api/roadmap-templates/devops/items/{n}");
                Assert.Equal(
                    (n, week, item.Title, item.DescriptionMd, item.ResourceUrl),
                    (lesson.GetProperty("number").GetInt32(), lesson.GetProperty("weekPosition").GetInt32(),
                        lesson.GetProperty("title").GetString(), lesson.GetProperty("descriptionMd").GetString(),
                        lesson.GetProperty("resourceUrl").GetString()));
                Assert.Equal(template.ItemCount, lesson.GetProperty("itemCount").GetInt32());
            }
        }

        foreach (var path in new[] { "devops/items/0", "devops/items/-1", "devops/items/29", "devops/items/2147483647", "khong-co/items/1", "DEVOPS/items/1" })
        {
            await ProblemAsync(user, HttpMethod.Get, $"/api/roadmap-templates/{path}", HttpStatusCode.NotFound, "not_found");
        }

        using var anonymous = Host.Api.CreateBffClient(clientIp: "10.27.0.4");
        using var res = await anonymous.GetAsync("/api/roadmap-templates/devops/items/1", Ct);
        await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Empty(await RoadmapsOfAsync(user));
    }

    [Fact]
    public async Task TC235_Migration_dien_ma_mau_tu_nhat_ky()
    {
        var api = new NpgsqlConnectionStringBuilder(await Database.CreateSeparateDatabaseAsync());
        var owner = new NpgsqlConnectionStringBuilder(Database.OwnerConnectionString) { Database = api.Database, Pooling = false }.ConnectionString;
        await using var db = DatabaseFixture.CreateContext(owner);
        var user = await DatabaseFixture.AddUserAsync(db, Ct);

        Roadmap Add(string title, string? after)
        {
            var roadmap = new Roadmap { UserId = user.Id, Title = title, CreatedAt = Yesterday, UpdatedAt = Yesterday };
            db.Roadmaps.Add(roadmap);
            if (after is not null)
            {
                db.ActivityLogs.Add(new Modules.Platform.ActivityLog
                {
                    UserId = user.Id,
                    EntityType = ActivityEntityType.Roadmap,
                    EntityId = roadmap.Id,
                    RoadmapId = roadmap.Id,
                    Action = ActivityAction.Created,
                    After = after,
                    OccurredAt = Yesterday,
                });
            }

            return roadmap;
        }

        Add("Từ mẫu", """{"title":"DevOps","templateId":"devops","weekCount":10,"itemCount":28}""");
        Add("Mất nhật ký", null);
        Add("Tự tạo", """{"title":"Tự tạo"}""");
        await db.SaveChangesAsync(Ct);

        // Lùi về bản trước rồi chạy lại đúng migration này trên dữ liệu có sẵn.
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("AddHomeworks", Ct);
        await migrator.MigrateAsync(cancellationToken: Ct);

        db.ChangeTracker.Clear();
        var rows = await db.Roadmaps.AsNoTracking().OrderBy(r => r.Title).ToListAsync(Ct);
        Assert.Equal(
            [("Mất nhật ký", null), ("Từ mẫu", "devops"), ("Tự tạo", null)],
            rows.Select(r => (r.Title, r.TemplateId)).OrderBy(r => r.Title, StringComparer.Ordinal));
        Assert.All(rows, r => Assert.Equal((Yesterday, null), (r.UpdatedAt, r.PausedAt)));
    }

    private async Task<Guid> BoardAsync(Account user, string templateId, HttpStatusCode expected)
    {
        using var res = await SendAsync(user, HttpMethod.Post, "/api/roadmaps/from-template", new { templateId });
        return await RoadmapIdAsync(res, expected);
    }

    private async Task<Guid> RestartAsync(Account user, Guid roadmapId, HttpStatusCode expected)
    {
        using var res = await SendAsync(user, HttpMethod.Post, $"/api/roadmaps/{roadmapId}/restart");
        return await RoadmapIdAsync(res, expected);
    }

    private static async Task<Guid> RoadmapIdAsync(HttpResponseMessage res, HttpStatusCode expected)
    {
        Assert.Equal(expected, res.StatusCode);
        var id = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        Assert.Equal(expected == HttpStatusCode.Created ? $"/api/roadmaps/{id}" : null, res.Headers.Location?.OriginalString);
        return id;
    }

    private async Task<Guid> SeedCourseAsync(Account user, string title, DateTimeOffset updatedAt, DateTimeOffset? pausedAt)
    {
        await using var db = Database.CreateContext();
        var roadmap = new Roadmap
        {
            UserId = user.Id,
            Title = title,
            TemplateId = "devops",
            PausedAt = pausedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);
        return roadmap.Id;
    }

    private Task<JsonElement> SetStatusAsync(Account user, Guid itemId, string status, int version) =>
        OkAsync(user, HttpMethod.Patch, $"/api/items/{itemId}", new { status, version });

    private Task<JsonElement> OutlineAsync(Account user, Guid roadmapId) =>
        OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{roadmapId}");

    private async Task<List<JsonElement>> RoadmapsOfAsync(Account user) =>
        [.. (await OkAsync(user, HttpMethod.Get, "/api/roadmaps")).GetProperty("items").EnumerateArray()];

    private async Task<Guid[]> OrderAsync(Account user) =>
        [.. (await RoadmapsOfAsync(user)).Select(r => r.GetProperty("id").GetGuid())];

    private async Task<JsonElement> ListedAsync(Account user, Guid roadmapId) =>
        (await RoadmapsOfAsync(user)).Single(r => r.GetProperty("id").GetGuid() == roadmapId);

    private async Task<Guid[]> DashboardAsync(Account user) =>
        [.. (await OkAsync(user, HttpMethod.Get, "/api/dashboard")).GetProperty("roadmaps").EnumerateArray()
            .Select(r => r.GetProperty("id").GetGuid())];

    /// <summary>Bài nên học tiếp dạng "loại id tên tuần". Danh sách và Tổng quan phải nói giống nhau.</summary>
    private async Task<string> NextStepAsync(Account user, Guid roadmapId)
    {
        var listed = Describe((await ListedAsync(user, roadmapId)).GetProperty("nextStep"));
        var dashboard = (await OkAsync(user, HttpMethod.Get, "/api/dashboard")).GetProperty("roadmaps").EnumerateArray()
            .Single(r => r.GetProperty("id").GetGuid() == roadmapId);
        Assert.Equal(listed, Describe(dashboard.GetProperty("nextStep")));
        return listed;

        static string Describe(JsonElement step) => step.ValueKind == JsonValueKind.Null
            ? "-"
            : $"{step.GetProperty("type").GetString()} {step.GetProperty("id").GetGuid()} {step.GetProperty("title").GetString() ?? "-"} {step.GetProperty("weekPosition").GetInt32()}";
    }

    // Host riêng có khóa ký riêng nên phải tự cấp phiên.
    private static async Task<HttpClient> ClientForAsync(WebApplicationFactory<Program> api, Account user)
    {
        using var scope = api.Services.CreateScope();
        var tokens = await scope.ServiceProvider.GetRequiredService<SessionService>()
            .CreateAsync(user.Id, "MultiCourseTest/1.0", IPAddress.Parse("10.27.0.5"), Ct);
        var client = api.CreateBffClient(clientIp: "10.27.0.5");
        client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);
        return client;
    }

    private sealed class FailItemInsert : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("INSERT INTO items", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                throw new InvalidOperationException("Lỗi giả lập khi chép bài của mẫu");
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("INSERT INTO items", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                throw new InvalidOperationException("Lỗi giả lập khi chép bài của mẫu");
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }
}
