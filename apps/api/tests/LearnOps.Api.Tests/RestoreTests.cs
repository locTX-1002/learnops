using System.Net;
using System.Text.Json;

namespace LearnOps.Api.Tests;

// FR-13, FR-14, UC-06, BR-19, BR-23, TC-62, TC-88, TC-98, TC-163e, TC-181b, TC-193, TC-194b, TC-195.
public sealed class RestoreTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC62_TC181_Khoi_phuc_lo_trinh_ve_du_tuan_muc_cung_lo_va_khong_gan_lai_ghi_chu()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "B"], ["C", "D"], ["E"]);
        var note = await SeedNoteAsync(user.Id, tree["M"]);
        var log = await SeedErrorLogAsync(user.Id, tree["M"]);
        await DeleteAsync(user, $"/api/items/{tree["B"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[2]);
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        Advance(60);

        var body = await RestoreOkAsync(user, "roadmap", tree.RoadmapId);

        Assert.Equal(["type", "id"], body.EnumerateObject().Select(p => p.Name));
        Assert.Equal("1:Tuần 1 2:Tuần 2", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Equal("1:M", await LayoutAsync(tree.Weeks[0]));
        Assert.Equal("1:C 2:D", await LayoutAsync(tree.Weeks[1]));
        Assert.NotNull((await GetItemAsync(tree["B"])).DeletedAt);
        Assert.NotNull((await GetItemAsync(tree["E"])).DeletedAt);
        Assert.Null((await GetNoteAsync(note)).ItemId);
        Assert.Null((await GetErrorLogAsync(log)).ItemId);
        var restored = Assert.Single(await GetLogsAsync(user.Id, "Restored"));
        Assert.Equal("trash", JsonSerializer.Deserialize<JsonElement>(restored.After!).GetProperty("via").GetString());
        Assert.Equal(tree.RoadmapId, restored.RoadmapId);
    }

    [Fact]
    public async Task TC88_Khoi_phuc_muc_khi_tuan_da_xoa_ve_cuoi_tuan_lien_truoc_va_doi_lo_trinh_truoc()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A", "Z"], ["M"], ["C"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        Advance(60);

        var body = await RestoreOkAsync(user, "item", tree["M"]);
        Assert.Equal((tree.Weeks[0], 3), (body.GetProperty("weekId").GetGuid(), body.GetProperty("position").GetInt32()));
        Assert.Equal("1:A 2:Z 3:M", await LayoutAsync(tree.Weeks[0]));
        Assert.Equal(BaseTime.AddSeconds(60), (await GetRoadmapAsync(tree.RoadmapId)).UpdatedAt);

        await DeleteAsync(user, $"/api/items/{tree["Z"]}");
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        var before = await SnapshotAsync(user.Id);
        foreach (var path in new[] { $"item/{tree["Z"]}", $"week/{tree.Weeks[1]}" })
        {
            var problem = await ProblemAsync(user, HttpMethod.Post, $"/api/trash/{path}/restore", HttpStatusCode.Conflict, "parent_in_trash");
            var parent = problem.GetProperty("parent");
            Assert.Equal(("roadmap", tree.RoadmapId), (parent.GetProperty("type").GetString(), parent.GetProperty("id").GetGuid()));
        }

        Assert.Equal(before, await SnapshotAsync(user.Id));
    }

    [Fact]
    public async Task TC88_Khong_con_tuan_truoc_thi_lay_tuan_dau_tien_con_lai()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"], ["B"], ["C"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[0]);
        await RestoreOkAsync(user, "item", tree["M"]);
        Assert.Equal("1:B 2:M", await LayoutAsync(tree.Weeks[1]));
    }

    [Fact]
    public async Task TC193_Khong_con_tuan_thi_409_them_tuan_roi_khoi_phuc_duoc()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "N"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[0]);

        var before = await SnapshotAsync(user.Id);
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/item/{tree["M"]}/restore", HttpStatusCode.Conflict, "week_required");
        Assert.Equal(before, await SnapshotAsync(user.Id));

        var week = await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{tree.RoadmapId}/weeks", new { name = "Mới", structureVersion = 1 });
        var body = await RestoreOkAsync(user, "item", tree["M"]);
        Assert.Equal(week.GetProperty("id").GetGuid(), body.GetProperty("weekId").GetGuid());
        Assert.Equal(1, body.GetProperty("position").GetInt32());
    }

    [Fact]
    public async Task TC195_Khoi_phuc_muc_va_tuan_ve_cuoi_va_tang_phien_ban_cau_truc()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M1", "M2", "M3"], ["P1", "P2"], ["Q"]);
        await DeleteAsync(user, $"/api/items/{tree["M1"]}");
        Advance(60);
        await RestoreOkAsync(user, "item", tree["M1"]);
        Assert.Equal("1:M2 2:M3 3:M1", await LayoutAsync(tree.Weeks[0]));

        await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        Advance(60);
        var body = await RestoreOkAsync(user, "week", tree.Weeks[1]);
        Assert.Equal(3, body.GetProperty("position").GetInt32());
        Assert.False(body.TryGetProperty("weekId", out _));
        Assert.Equal("1:Tuần 1 2:Tuần 3 3:Tuần 2", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Equal("1:P1 2:P2", await LayoutAsync(tree.Weeks[1]));

        // Phiên bản lấy trước khi khôi phục (1) đã cũ.
        using var stale = await SendAsync(user, HttpMethod.Post, $"/api/weeks/{tree.Weeks[0]}/move", new { position = 2, structureVersion = 1 });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }

    [Fact]
    public async Task TC163e_Khoi_phuc_muc_tu_thung_rac_khong_gan_lai_lien_ket()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"]);
        var note = await SeedNoteAsync(user.Id, tree["M"]);
        var log = await SeedErrorLogAsync(user.Id, tree["M"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        Advance(60);
        await RestoreOkAsync(user, "item", tree["M"]);
        Assert.Null((await GetNoteAsync(note)).ItemId);
        Assert.Null((await GetErrorLogAsync(log)).ItemId);
    }

    [Fact]
    public async Task Khoi_phuc_ghi_chu_va_loi_giu_lien_ket_neu_muc_con_song()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"], ["N"]);
        var kept = await SeedNoteAsync(user.Id, tree["M"]);
        var dropped = await SeedErrorLogAsync(user.Id, tree["N"]);
        await DeleteAsync(user, $"/api/notes/{kept}");
        await DeleteAsync(user, $"/api/error-logs/{dropped}");
        await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        Advance(60);

        await RestoreOkAsync(user, "note", kept);
        await RestoreOkAsync(user, "error-log", dropped);

        var n = await GetNoteAsync(kept);
        Assert.Equal((null, tree["M"], 3, Yesterday), (n.DeletedAt, n.ItemId, n.RowVersion, n.UpdatedAt));
        var e = await GetErrorLogAsync(dropped);
        Assert.Equal((null, null, 3, Yesterday), (e.DeletedAt, e.ItemId, e.RowVersion, e.UpdatedAt));
    }

    [Fact]
    public async Task Hai_lan_khoi_phuc_muc_cung_luc_mot_200_mot_404()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "N"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        var path = $"/api/trash/item/{tree["M"]}/restore";

        await using var hold = await HoldRowAsync("roadmaps", tree.RoadmapId);
        var first = SendAsync(user, HttpMethod.Post, path);
        var blocked = await WaitForBlockedAsync(hold.Pid, "roadmaps", 1, first);
        var second = SendAsync(user, HttpMethod.Post, path);
        await WaitForBlockedAsync(blocked[0], "roadmaps", 1, first, second);
        await hold.ReleaseAsync();

        using var r1 = await first;
        using var r2 = await second;
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.NotFound], new[] { r1.StatusCode, r2.StatusCode }.Order());
        Assert.Equal("1:N 2:M", await LayoutAsync(tree.Weeks[0]));
        Assert.Single(await GetLogsAsync(user.Id, "Restored"));
    }

    [Fact]
    public async Task TC98_TC194b_Khong_phai_dong_goc_dang_dung_hoac_cua_nguoi_khac_tra_404()
    {
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(owner.Id, "L", ["A"], ["B", "C"]);
        var live = await SeedTreeAsync(owner.Id, "Đang dùng", ["X"]);
        var note = await SeedNoteAsync(owner.Id, null);
        var log = await SeedErrorLogAsync(owner.Id, null);
        await DeleteAsync(owner, $"/api/items/{tree["C"]}");
        await DeleteWeekAsync(owner, tree, tree.Weeks[1]);

        // Mục đi cùng lô tuần không phải dòng gốc.
        await AssertNotFoundAsync(owner, $"item/{tree["B"]}");
        await DeleteAsync(owner, $"/api/roadmaps/{tree.RoadmapId}");
        await DeleteAsync(owner, $"/api/notes/{note}");
        await DeleteAsync(owner, $"/api/error-logs/{log}");

        await AssertNotFoundAsync(
            owner, $"week/{tree.Weeks[0]}", $"item/{tree["A"]}", $"roadmap/{live.RoadmapId}", $"week/{live.Weeks[0]}", $"item/{live["X"]}", $"note/{tree["C"]}");
        await AssertNotFoundAsync(
            other, $"roadmap/{tree.RoadmapId}", $"week/{tree.Weeks[1]}", $"item/{tree["C"]}", $"note/{note}", $"error-log/{log}", $"note/{Guid.NewGuid()}");

        var problem = await ProblemAsync(owner, HttpMethod.Post, $"/api/trash/Note/{note}/restore", HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(problem.GetProperty("errors").TryGetProperty("type", out _));

        async Task AssertNotFoundAsync(Account account, params string[] paths)
        {
            var before = await SnapshotAsync(owner.Id);
            foreach (var path in paths)
            {
                await ProblemAsync(account, HttpMethod.Post, $"/api/trash/{path}/restore", HttpStatusCode.NotFound, "not_found");
            }

            Assert.Equal(before, await SnapshotAsync(owner.Id));
        }
    }
}
