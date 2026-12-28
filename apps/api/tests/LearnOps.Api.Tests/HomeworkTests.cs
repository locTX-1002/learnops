using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// FR-17, BR-50 đến BR-54, BR-23, NFR-02, TC-212 đến TC-224.
public sealed class HomeworkTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    private const string Link = "https://github.com/a/b";

    [Fact]
    public async Task TC213_TC214_Thieu_gi_thi_khong_nop_duoc_nop_du_thi_tuan_sau_mo()
    {
        // Bỏ kiểm https, bỏ kiểm tiêu chí hoặc mở tuần khi chưa nộp thì đỏ.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"], ["C"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "Chạy được", "Có README");
        var id = homework.GetProperty("id").GetGuid();
        Assert.Equal(["True:False", "False:-", "False:-"], await GatesAsync(user, tree));

        var before = await SnapshotAsync(user.Id);
        await InvalidAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { version = 0 }, "submissionUrl");
        foreach (var url in new[] { "", "  ", "http://a.test", "javascript:alert(1)", "https://", "ftp://a.test", "https://a.test/" + new string('x', 2000) })
        {
            await InvalidAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = url, version = 0 }, "submissionUrl");
        }

        await InvalidAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link }, "version");
        await InvalidAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link, version = 0 }, "criteria");
        Assert.Equal(before, await SnapshotAsync(user.Id));

        await TickAsync(user, homework, 0);
        await InvalidAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link, version = 0 }, "criteria");
        await TickAsync(user, homework, 1);
        Assert.Equal(["True:False", "False:-", "False:-"], await GatesAsync(user, tree));

        Advance(60);
        var submitted = await SubmitAsync(user, id, Link, 0);
        Assert.Equal(BaseTime.AddSeconds(60), submitted.GetProperty("submittedAt").GetDateTimeOffset());
        Assert.Equal(1, submitted.GetProperty("version").GetInt32());
        Assert.Equal(["True:True", "True:-", "True:-"], await GatesAsync(user, tree));
        Assert.Equal(BaseTime.AddSeconds(60), (await GetRoadmapAsync(tree.RoadmapId)).UpdatedAt);
    }

    [Fact]
    public async Task TC215_Tuan_dong_chi_chan_chuyen_sang_xong()
    {
        // Bỏ kiểm ở máy chủ thì đỏ; chặn nhầm bỏ tích, sửa tên hoặc ghi chú cũng đỏ.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B", "DaXong"], ["C"]);
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["DaXong"]}", new { status = "done", version = 0 });
        var id = (await AddHomeworkAsync(user, tree.Weeks[0], "Đạt")).GetProperty("id").GetGuid();
        await AddHomeworkAsync(user, tree.Weeks[1], "Đạt");

        foreach (var title in new[] { "B", "C" })
        {
            using var res = await SendAsync(user, HttpMethod.Patch, $"/api/items/{tree[title]}", new { status = "done", version = 0 });
            await ProblemAssert.IsAsync(res, HttpStatusCode.Conflict, "week_locked");
            Assert.Equal(ItemStatus.Todo, (await GetItemAsync(tree[title])).Status);
            // Bài tập đứng đầu là cái phải làm trước, kể cả khi còn bài khác cũng chặn.
            var detail = await OkAsync(user, HttpMethod.Get, $"/api/items/{tree[title]}");
            Assert.Equal(id, detail.GetProperty("blockingHomeworkId").GetGuid());
        }

        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["B"]}", new { title = "B2", status = "in_progress", version = 0 });
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["DaXong"]}", new { title = "Đổi tên", version = 1 });
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["DaXong"]}", new { status = "todo", version = 2 });
        await OkAsync(user, HttpMethod.Post, "/api/notes", new { itemId = tree["B"], contentMd = "Ghi chú" });

        // Tuần đang có bài tập thì chính nó vẫn mở.
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["A"]}", new { status = "done", version = 0 });
        var open = await OkAsync(user, HttpMethod.Get, $"/api/items/{tree["A"]}");
        Assert.Equal(JsonValueKind.Null, open.GetProperty("blockingHomeworkId").ValueKind);
    }

    [Fact]
    public async Task TC216_TC217_Nop_khi_chua_hoc_bai_nao_doi_link_giu_gio_nop()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "Đạt");
        var id = homework.GetProperty("id").GetGuid();
        await TickAsync(user, homework, 0);
        await SubmitAsync(user, id, Link, 0);

        Advance(300);
        var again = await SubmitAsync(user, id, Link, 0); // bấm đúp: bản cũ nhưng cùng link thì vẫn thành công
        Assert.Equal(1, again.GetProperty("version").GetInt32());
        var changed = await OkAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new { submissionUrl = Link + "/v2", version = 1 });
        Assert.Equal(Link + "/v2", changed.GetProperty("submissionUrl").GetString());
        Assert.Equal(BaseTime, changed.GetProperty("submittedAt").GetDateTimeOffset());
        await InvalidAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new { submissionUrl = (string?)null, version = 2 }, "submissionUrl");
        var resubmitted = await SubmitAsync(user, id, Link + "/v3", 2);
        Assert.Equal(BaseTime, resubmitted.GetProperty("submittedAt").GetDateTimeOffset());
        Assert.Equal(["True:True", "True:-"], await GatesAsync(user, tree));

        // Tiến độ không tính bài tập (Lộc chốt 28/12/2026).
        var roadmap = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{tree.RoadmapId}");
        Assert.Equal(0, roadmap.GetProperty("percent").GetInt32());
    }

    [Fact]
    public async Task TC218_TC222_Doi_thu_tu_tuan_thi_tinh_lai_khong_co_bai_tap_thi_moi_tuan_mo()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"], ["C"]);
        Assert.Equal(["True:-", "True:-", "True:-"], await GatesAsync(user, tree));

        await AddHomeworkAsync(user, tree.Weeks[0], "Đạt");
        var version = await GetStructureVersionAsync(tree.RoadmapId);
        await OkAsync(user, HttpMethod.Post, $"/api/weeks/{tree.Weeks[0]}/move", new { position = 2, structureVersion = version });
        Assert.Equal(["True:-", "True:False", "False:-"], await GatesAsync(user, tree));
    }

    [Fact]
    public async Task TC219_Nguoi_khac_khong_doc_sua_nop_xoa_duoc()
    {
        // Thiếu lọc user_id ở bất kỳ đường nào thì đỏ.
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(owner.Id, "L", ["A"], ["B"]);
        var otherTree = await SeedTreeAsync(other.Id, "L", ["CuaB"]);
        var homework = await AddHomeworkAsync(owner, tree.Weeks[0], "Đạt");
        var id = homework.GetProperty("id").GetGuid();
        var criterion = CriterionId(homework, 0);
        var before = await SnapshotAsync(owner.Id);

        (HttpMethod Method, string Path, object? Body)[] calls =
        [
            (HttpMethod.Get, $"/api/homeworks/{id}", null),
            (HttpMethod.Patch, $"/api/homeworks/{id}", new { briefMd = "x", version = 0 }),
            (HttpMethod.Patch, $"/api/homeworks/{id}/criteria/{criterion}", new { isMet = true }),
            (HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link, version = 0 }),
            (HttpMethod.Delete, $"/api/homeworks/{id}", null),
            (HttpMethod.Post, $"/api/weeks/{tree.Weeks[1]}/homework", NewHomework("Đạt")),
        ];
        foreach (var (method, path, body) in calls)
        {
            using var res = await SendAsync(other, method, path, body);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        Assert.Equal(before, await SnapshotAsync(owner.Id));

        // Tiêu chí không gắn được bài học của người khác.
        await InvalidAsync(
            owner, HttpMethod.Post, $"/api/weeks/{tree.Weeks[1]}/homework",
            new { briefMd = "Đề", criteria = new[] { new { title = "Đạt", itemId = otherTree["CuaB"] } } }, "criteria");

        var batch = await DeleteAsync(owner, $"/api/homeworks/{id}");
        await ProblemAsync(other, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.NotFound, "not_found");
        await ProblemAsync(other, HttpMethod.Post, $"/api/trash/homework/{id}/restore", HttpStatusCode.NotFound, "not_found");
        await ProblemAsync(other, HttpMethod.Delete, $"/api/trash/homework/{id}", HttpStatusCode.NotFound, "not_found");
    }

    [Fact]
    public async Task TC220_Hai_tab_ban_cu_nhan_409_tich_hai_o_khac_nhau_deu_giu()
    {
        var user = await AddAccountAsync();
        var item = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var homework = await AddHomeworkAsync(user, item.Weeks[0], "Một", "Hai");
        var id = homework.GetProperty("id").GetGuid();
        await Task.WhenAll(TickAsync(user, homework, 0), TickAsync(user, homework, 1));

        // Tab 1 bỏ tiêu chí thứ hai, thêm tiêu chí mới; dấu tích của dòng giữ lại không mất.
        var updated = await OkAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new
        {
            briefMd = "Đề mới",
            criteria = new object[] { new { title = "Mới" }, new { id = CriterionId(homework, 0), title = "Một sửa", itemId = item["A"] } },
            version = 0,
        });
        Assert.Equal(["Mới:False:-", "Một sửa:True:A"], updated.GetProperty("criteria").EnumerateArray().Select(c =>
            $"{c.GetProperty("title").GetString()}:{c.GetProperty("isMet").GetBoolean()}:{c.GetProperty("itemTitle").GetString() ?? "-"}"));

        // Tab 2 còn bản cũ, gửi tiêu chí đã bị xóa: phải là 409 để tải lại, không phải lỗi nhập liệu.
        using (var stale = await SendAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new
        {
            criteria = new[] { new { id = CriterionId(homework, 1), title = "Hai" } },
            version = 0,
        }))
        {
            var problem = await ProblemAssert.IsAsync(stale, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(1, problem.GetProperty("currentVersion").GetInt32());
        }

        using (var staleSubmit = await SendAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link, version = 0 }))
        {
            await ProblemAssert.IsAsync(staleSubmit, HttpStatusCode.Conflict, "version_conflict");
        }

        // Gửi lại đúng nội dung đang lưu thì thành công, không tăng phiên bản.
        var same = await OkAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new { briefMd = "Đề mới", version = 0 });
        Assert.Equal(1, same.GetProperty("version").GetInt32());
    }

    [Fact]
    public async Task TC220_Hai_tab_cung_nop_thi_chi_mot_link_thang()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "Đạt");
        var id = homework.GetProperty("id").GetGuid();
        await TickAsync(user, homework, 0);

        await using var held = await HoldRowAsync("roadmaps", tree.RoadmapId);
        var requests = new[] { "/1", "/2" }
            .Select(suffix => SendAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = Link + suffix, version = 0 }))
            .ToArray();
        await WaitForBlockedAsync(held.Pid, "roadmaps", 1, requests);
        await held.ReleaseAsync();
        var statuses = (await Task.WhenAll(requests)).Select(r => (int)r.StatusCode).Order();
        Assert.Equal([200, 409], statuses);
    }

    [Fact]
    public async Task TC221_Xoa_tuan_roi_hoan_tac_hoac_khoi_phuc_thi_bai_tap_ve_du()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "Đạt", "Chưa");
        var id = homework.GetProperty("id").GetGuid();
        await TickAsync(user, homework, 0);
        await OkAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new { submissionUrl = Link, version = 0 });
        var expected = (await OkAsync(user, HttpMethod.Get, $"/api/homeworks/{id}")).GetRawText();

        var batch = await DeleteWeekAsync(user, tree, tree.Weeks[0]);
        await ProblemAsync(user, HttpMethod.Get, $"/api/homeworks/{id}", HttpStatusCode.NotFound, "not_found");
        Assert.Equal(["True:-"], await GatesAsync(user, tree)); // tuần chặn đã đi thì tuần còn lại mở
        await UndoOkAsync(user, batch);
        Assert.Equal(expected, (await OkAsync(user, HttpMethod.Get, $"/api/homeworks/{id}")).GetRawText());
        Assert.Equal(["True:False", "False:-"], await GatesAsync(user, tree));

        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        await ProblemAsync(user, HttpMethod.Get, $"/api/homeworks/{id}", HttpStatusCode.NotFound, "not_found");
        await RestoreOkAsync(user, "roadmap", tree.RoadmapId);
        Assert.Equal(expected, (await OkAsync(user, HttpMethod.Get, $"/api/homeworks/{id}")).GetRawText());
    }

    [Fact]
    public async Task TC223_Xoa_rieng_bai_tap_mo_tuan_sau_hoan_tac_khoi_phuc_va_xoa_han()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var first = (await AddHomeworkAsync(user, tree.Weeks[0], "Đạt")).GetProperty("id").GetGuid();
        using (var duplicate = await SendAsync(user, HttpMethod.Post, $"/api/weeks/{tree.Weeks[0]}/homework", NewHomework("Đạt")))
        {
            await ProblemAssert.IsAsync(duplicate, HttpStatusCode.Conflict, "homework_exists");
        }

        await UndoOkAsync(user, await DeleteAsync(user, $"/api/homeworks/{first}"));
        Assert.Equal(["True:False", "False:-"], await GatesAsync(user, tree));

        var batch = await DeleteAsync(user, $"/api/homeworks/{first}");
        Assert.Equal(["True:-", "True:-"], await GatesAsync(user, tree));
        Assert.Equal([first], await TrashedHomeworksAsync(user));

        // Tuần đã có bài tập mới thì không ghi đè, bài cũ vẫn ở Thùng rác.
        var second = (await AddHomeworkAsync(user, tree.Weeks[0], "Đạt")).GetProperty("id").GetGuid();
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.Conflict, "undo_conflict");
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/homework/{first}/restore", HttpStatusCode.Conflict, "homework_exists");
        await DeleteAsync(user, $"/api/homeworks/{second}");
        await RestoreOkAsync(user, "homework", first);
        Assert.Equal([second], await TrashedHomeworksAsync(user));

        // Tuần vào thùng rác thì bài đã xóa riêng ẩn theo, tuần về thì hiện lại.
        var weekBatch = await DeleteWeekAsync(user, tree, tree.Weeks[0]);
        Assert.Empty(await TrashedHomeworksAsync(user));
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/homework/{second}/restore", HttpStatusCode.NotFound, "not_found");
        await UndoOkAsync(user, weekBatch);
        Assert.Equal([second], await TrashedHomeworksAsync(user));

        // Xóa vĩnh viễn một bài không đụng bài khác cũng đang ở Thùng rác.
        await DeleteAsync(user, $"/api/homeworks/{first}");
        await OkAsync(user, HttpMethod.Delete, $"/api/trash/homework/{second}");
        await using var db = Database.CreateContext();
        Assert.Equal([first], await db.Homeworks.IgnoreQueryFilters().Where(h => h.UserId == user.Id).Select(h => h.Id).ToListAsync(Ct));
        Assert.Equal(1, await db.HomeworkCriteria.CountAsync(c => c.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task TC224_Tong_quan_nop_bai_thi_qua_tuan_chua_nop_thi_o_lai()
    {
        // Tuần xong hết mục nhưng chưa nộp vẫn là tuần hiện tại; đã nộp thì sang tuần sau dù còn mục bỏ qua.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A", "BoQua"], ["B"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "Đạt");
        var id = homework.GetProperty("id").GetGuid();
        foreach (var title in new[] { "A", "BoQua" })
        {
            await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree[title]}", new { status = "done", version = 0 });
        }

        Assert.Equal($"{tree.Weeks[0]} False | current todo", await DashboardAsync(user));

        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["BoQua"]}", new { status = "todo", version = 1 });
        await TickAsync(user, homework, 0);
        await SubmitAsync(user, id, Link, 0);
        Assert.Equal($"{tree.Weeks[1]} - | done current", await DashboardAsync(user));

        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["B"]}", new { status = "done", version = 0 });
        Assert.Equal($"{tree.Weeks[0]} True | current done", await DashboardAsync(user));

        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["BoQua"]}", new { status = "done", version = 2 });
        Assert.Equal("null | done done", await DashboardAsync(user));
    }

    [Fact]
    public async Task Noi_dung_sai_tra_400_dung_bien_thi_nhan()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"]);
        var path = $"/api/weeks/{tree.Weeks[0]}/homework";
        object[] Criteria(int count, int length = 1) => [.. Enumerable.Range(0, count).Select(_ => new { title = new string('c', length) })];

        await InvalidAsync(user, HttpMethod.Post, path, new { criteria = Criteria(1) }, "briefMd");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a\0", criteria = Criteria(1) }, "briefMd");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = new string('a', 10_001), criteria = Criteria(1) }, "briefMd");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", sampleMd = new string('a', 10_001), criteria = Criteria(1) }, "sampleMd");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a" }, "criteria");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", criteria = Criteria(0) }, "criteria");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", criteria = Criteria(11) }, "criteria");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", criteria = Criteria(1, 301) }, "criteria");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", criteria = new object?[] { null } }, "criteria");
        await InvalidAsync(user, HttpMethod.Post, path, new { briefMd = "a", criteria = new[] { new { id = Guid.NewGuid(), title = "x" } } }, "criteria");

        var created = await OkAsync(user, HttpMethod.Post, path, new
        {
            briefMd = new string('a', 10_000),
            hintStartMd = " ",
            criteria = Criteria(10, 300),
        });
        Assert.Equal(10, created.GetProperty("criteria").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, created.GetProperty("hintStartMd").ValueKind);
        await InvalidAsync(user, HttpMethod.Patch, $"/api/homeworks/{created.GetProperty("id").GetGuid()}/criteria/{CriterionId(created, 0)}", new { }, "isMet");
    }

    [Fact]
    public async Task Nhat_ky_va_log_khong_chua_noi_dung_bai_tap()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"]);
        var homework = await AddHomeworkAsync(user, tree.Weeks[0], "TieuChiBiMat");
        var id = homework.GetProperty("id").GetGuid();
        await OkAsync(user, HttpMethod.Patch, $"/api/homeworks/{id}", new { briefMd = "DeBiMat", version = 0 });
        await TickAsync(user, homework, 0);
        await SubmitAsync(user, id, "https://a.test/LinkBiMat", 1);
        await DeleteAsync(user, $"/api/homeworks/{id}");

        var logs = await GetLogsAsync(user.Id);
        Assert.Equal(["Created", "Updated", "StatusChanged", "Deleted"], logs.Select(a => a.Action.ToString()));
        Assert.DoesNotContain(logs, a => $"{a.Before}{a.After}".Contains("BiMat", StringComparison.Ordinal));
        Assert.DoesNotContain(Host.Logs.Lines, l => l.Contains("BiMat", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC212_Dung_mau_chep_du_bai_tap_va_gan_dung_bai_hoc_lai()
    {
        var json = TemplateJson(2);
        await using var api = Host.Api.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.PostConfigure<RoadmapTemplateOptions>(options => options.JsonLoader = _ => json)));
        var user = await AddAccountAsync();
        using var client = api.CreateBffClient(clientIp: "10.27.0.3");
        using (var scope = api.Services.CreateScope())
        {
            // Host riêng có khóa ký riêng nên phải tự cấp phiên.
            var sessions = scope.ServiceProvider.GetRequiredService<Modules.Accounts.Sessions.SessionService>();
            var tokens = await sessions.CreateAsync(user.Id, "HomeworkTest/1.0", IPAddress.Parse("10.27.0.3"), Ct);
            client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);
        }

        using var res = await client.PostAsJsonAsync("/api/roadmaps/from-template", new { templateId = "mau" }, Ct);
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync(Ct));

        // Danh sách mẫu công khai không kèm đề và bài mẫu.
        Assert.DoesNotContain("BaiMau", await client.GetStringAsync("/api/roadmap-templates", Ct), StringComparison.Ordinal);

        await using var db = Database.CreateContext();
        var homework = await db.Homeworks.SingleAsync(h => h.UserId == user.Id, Ct);
        Assert.Equal(("De", "GoiY", null, "BaiMau", null), (homework.BriefMd, homework.HintStartMd, homework.HintPitfallMd, homework.SampleMd, homework.SubmittedAt));
        var criteria = await db.HomeworkCriteria.Where(c => c.HomeworkId == homework.Id).OrderBy(c => c.Position).ToListAsync(Ct);
        var second = await db.Items.SingleAsync(i => i.UserId == user.Id && i.Title == "M2", Ct);
        Assert.Equal([("T1", (Guid?)second.Id), ("T2", null)], criteria.Select(c => (c.Title, c.ItemId)));
    }

    [Theory]
    [InlineData("tro-bai-khong-co", 3, "De", "De")]
    [InlineData("tro-bai-0", 0, "De", "De")]
    [InlineData("de-rong", 2, "", "")]
    [InlineData("link-http", 2, "[a](http://a.test)", "[a](http://a.test)")]
    [InlineData("lech-link", 2, "[a](https://a.test)", "[a](https://b.test)")]
    public void TC212_Mau_co_bai_tap_sai_thi_khong_khoi_dong(string name, int item, string viBrief, string enBrief)
    {
        var services = new ServiceCollection();
        services.AddRoadmapsModule();
        services.PostConfigure<RoadmapTemplateOptions>(options => options.JsonLoader = lang =>
            TemplateJson(item, lang == Common.UiLanguage.Vi ? viBrief : enBrief));
        using var provider = services.BuildServiceProvider();
        var error = Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IStartupValidator>().Validate());
        Assert.True(error.Message.Contains("bài tập", StringComparison.Ordinal), $"{name}: {error.Message}");
    }

    private static string TemplateJson(int item, string brief = "De") => JsonSerializer.Serialize(new
    {
        items = new[]
        {
            new
            {
                id = "mau",
                title = "T",
                description = "D",
                category = "programming",
                level = "beginner",
                weeks = new[]
                {
                    new
                    {
                        name = "W1",
                        items = new[] { new { title = "M1" }, new { title = "M2" } },
                        homework = new
                        {
                            briefMd = brief,
                            hintStartMd = "GoiY",
                            sampleMd = "BaiMau",
                            criteria = new object[] { new { title = "T1", item }, new { title = "T2" } },
                        },
                    },
                },
            },
        },
    });

    private static object NewHomework(params string[] criteria) =>
        new { briefMd = "Đề", criteria = criteria.Select(title => new { title }) };

    private Task<JsonElement> AddHomeworkAsync(Account user, Guid weekId, params string[] criteria) =>
        OkAsync(user, HttpMethod.Post, $"/api/weeks/{weekId}/homework", NewHomework(criteria));

    private static Guid CriterionId(JsonElement homework, int index) =>
        homework.GetProperty("criteria")[index].GetProperty("id").GetGuid();

    private Task<JsonElement> TickAsync(Account user, JsonElement homework, int index) =>
        OkAsync(user, HttpMethod.Patch,
            $"/api/homeworks/{homework.GetProperty("id").GetGuid()}/criteria/{CriterionId(homework, index)}", new { isMet = true });

    private Task<JsonElement> SubmitAsync(Account user, Guid id, string url, int version) =>
        OkAsync(user, HttpMethod.Post, $"/api/homeworks/{id}/submit", new { submissionUrl = url, version });

    private async Task InvalidAsync(Account user, HttpMethod method, string path, object body, string field)
    {
        using var res = await SendAsync(user, method, path, body);
        var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.Equal([field], problem.GetProperty("errors").EnumerateObject().Select(e => e.Name));
    }

    /// <summary>Mỗi tuần một chuỗi "mở:đã nộp", "-" là tuần không có bài tập.</summary>
    private async Task<string[]> GatesAsync(Account user, Tree tree)
    {
        var roadmap = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{tree.RoadmapId}");
        return [.. roadmap.GetProperty("weeks").EnumerateArray().Select(w =>
            $"{w.GetProperty("isOpen").GetBoolean()}:{Submitted(w.GetProperty("homework"))}")];
    }

    private static string Submitted(JsonElement homework) =>
        homework.ValueKind == JsonValueKind.Null ? "-" : homework.GetProperty("isSubmitted").GetBoolean().ToString();

    private async Task<string> DashboardAsync(Account user)
    {
        var roadmap = (await OkAsync(user, HttpMethod.Get, "/api/dashboard")).GetProperty("roadmaps")[0];
        var current = roadmap.GetProperty("currentWeek");
        var states = string.Join(' ', roadmap.GetProperty("weeks").EnumerateArray().Select(w => w.GetProperty("state").GetString()));
        return current.ValueKind == JsonValueKind.Null
            ? $"null | {states}"
            : $"{current.GetProperty("id").GetGuid()} {Submitted(current.GetProperty("homework"))} | {states}";
    }

    private async Task<Guid[]> TrashedHomeworksAsync(Account user) =>
        [.. (await OkAsync(user, HttpMethod.Get, "/api/trash?type=homework")).GetProperty("items").EnumerateArray()
            .Select(i => i.GetProperty("id").GetGuid())];
}
