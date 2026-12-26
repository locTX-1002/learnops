using System.Net;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// FR-13, UC-06, BR-19, BR-22, BR-23, TC-63b, TC-98, TC-187, TC-194.
public sealed class PurgeTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC63b_Xoa_vinh_vien_ghi_chu_va_loi_mat_khoi_DB_va_con_nhat_ky()
    {
        var user = await AddAccountAsync();
        var note = await SeedNoteAsync(user.Id, null, "TieuDeBiMat");
        var log = await SeedErrorLogAsync(user.Id, null, "TrieuChungBiMat", "tag-c");
        await DeleteAsync(user, $"/api/notes/{note}");
        await DeleteAsync(user, $"/api/error-logs/{log}");

        await PurgeOkAsync(user, "note", note);
        await PurgeOkAsync(user, "error-log", log);

        await using var db = Database.CreateContext();
        Assert.False(await db.Notes.IgnoreQueryFilters().AnyAsync(n => n.Id == note, Ct));
        Assert.False(await db.ErrorLogs.IgnoreQueryFilters().AnyAsync(e => e.Id == log, Ct));
        var purged = await GetLogsAsync(user.Id, "Purged");
        Assert.Equal([note, log], purged.Select(a => a.EntityId));
        Assert.All(purged, a => Assert.DoesNotContain("BiMat", $"{a.Before}{a.After}", StringComparison.Ordinal));
        await NotFoundAsync(user, $"note/{note}");
    }

    [Fact]
    public async Task TC187_Xoa_vinh_vien_lo_trinh_xoa_ca_tuan_muc_lich_su_va_giu_ghi_chu()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "X"], ["B"]);
        var live = await SeedTreeAsync(user.Id, "L2", ["Y"]);
        var note = await SeedNoteAsync(user.Id, tree["M"]);
        await OkAsync(user, HttpMethod.Patch, $"/api/roadmaps/{live.RoadmapId}", new { title = "L2 mới" });
        await DeleteAsync(user, $"/api/items/{tree["X"]}");
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        Assert.Contains(await GetLogsAsync(user.Id), a => a.RoadmapId == tree.RoadmapId);

        await PurgeOkAsync(user, "roadmap", tree.RoadmapId);

        await using var db = Database.CreateContext();
        Assert.False(await db.Roadmaps.IgnoreQueryFilters().AnyAsync(r => r.Id == tree.RoadmapId, Ct));
        Assert.False(await db.Weeks.IgnoreQueryFilters().AnyAsync(w => w.RoadmapId == tree.RoadmapId, Ct));
        Assert.False(await db.Items.IgnoreQueryFilters().AnyAsync(i => i.RoadmapId == tree.RoadmapId, Ct));
        var kept = await GetNoteAsync(note);
        Assert.Equal((null, null, null), (kept.DeletedAt, kept.ItemId, kept.PrevItemId));
        var logs = await GetLogsAsync(user.Id);
        Assert.DoesNotContain(logs, a => a.RoadmapId == tree.RoadmapId);
        Assert.Contains(logs, a => a.RoadmapId == live.RoadmapId);
        var purged = Assert.Single(logs, a => a.Action == ActivityAction.Purged);
        Assert.Equal((tree.RoadmapId, (Guid?)null), (purged.EntityId, purged.RoadmapId));

        var before = await SnapshotAsync(user.Id);
        await NotFoundAsync(user, $"roadmap/{tree.RoadmapId}");
        await NotFoundAsync(user, $"roadmap/{live.RoadmapId}");
        Assert.Equal(before, await SnapshotAsync(user.Id));
    }

    [Fact]
    public async Task Ham_xoa_lich_su_chi_nhan_lo_trinh_trong_thung_rac_cua_dung_nguoi()
    {
        // Hàm chạy bằng quyền user chủ nên tự nó phải chặn, kể cả khi API gọi nhầm.
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(owner.Id, "L", ["A"]);
        await OkAsync(owner, HttpMethod.Patch, $"/api/roadmaps/{tree.RoadmapId}", new { title = "L mới" });

        Assert.Equal(0, await CallAsync(owner.Id));
        await DeleteAsync(owner, $"/api/roadmaps/{tree.RoadmapId}");
        Assert.Equal(0, await CallAsync(other.Id));
        Assert.Equal(2, (await GetLogsAsync(owner.Id)).Count);
        Assert.Equal(2, await CallAsync(owner.Id));

        async Task<int> CallAsync(Guid userId)
        {
            await using var db = Database.CreateContext();
            return await db.Database
                .SqlQuery<int>($"SELECT public.purge_trashed_roadmap_history({userId}, {tree.RoadmapId}) AS \"Value\"")
                .SingleAsync(Ct);
        }
    }

    [Fact]
    public async Task TC194_Dong_di_cung_lo_tra_404_dong_goc_xoa_duoc()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "A"], ["B", "C"], ["D"]);
        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");

        var before = await SnapshotAsync(user.Id);
        await NotFoundAsync(user, $"week/{tree.Weeks[1]}");
        await NotFoundAsync(user, $"item/{tree["B"]}");
        Assert.Equal(before, await SnapshotAsync(user.Id));

        await PurgeOkAsync(user, "item", tree["M"]);
        await PurgeOkAsync(user, "roadmap", tree.RoadmapId);
        await using var db = Database.CreateContext();
        Assert.False(await db.Items.IgnoreQueryFilters().AnyAsync(i => i.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Xoa_vinh_vien_tuan_giu_muc_da_chuyen_sang_tuan_khac_va_giu_ghi_chu()
    {
        // Mục đã chuyển trỏ prev_week_id về tuần bị xóa cứng: khóa ngoại chỉ xóa trắng cột đó.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["Old", "Moved"]);
        var note = await SeedNoteAsync(user.Id, tree["Old"]);
        await DeleteAsync(user, $"/api/items/{tree["Old"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[1], $"itemsAction=move&targetWeekId={tree.Weeks[0]}");

        // Mục xóa riêng trước đó là dòng gốc, vẫn thuộc tuần nên mất theo tuần.
        await PurgeOkAsync(user, "week", tree.Weeks[1]);

        Assert.Equal("1:A 2:Moved", await LayoutAsync(tree.Weeks[0]));
        Assert.Null((await GetItemAsync(tree["Moved"])).PrevWeekId);
        await using var db = Database.CreateContext();
        Assert.False(await db.Items.IgnoreQueryFilters().AnyAsync(i => i.Id == tree["Old"], Ct));
        Assert.Null((await GetNoteAsync(note)).DeletedAt);
        var purged = Assert.Single(await GetLogsAsync(user.Id, "Purged"));
        Assert.Equal(tree.RoadmapId, purged.RoadmapId);
    }

    [Fact]
    public async Task Hoan_tac_xong_trong_luc_xoa_vinh_vien_cho_khoa_thi_404_va_khong_mat_du_lieu()
    {
        // Không kiểm lại sau khóa thì lộ trình vừa hoàn tác bị xóa cứng.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var batch = await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");

        await using var hold = await HoldRowAsync("roadmaps", tree.RoadmapId);
        var undo = UndoAsync(user, batch);
        var blocked = await WaitForBlockedAsync(hold.Pid, "roadmaps", 1, undo);
        var purge = SendAsync(user, HttpMethod.Delete, $"/api/trash/roadmap/{tree.RoadmapId}");
        await WaitForBlockedAsync(blocked[0], "purge_trashed_roadmap_history", 1, undo, purge);
        await hold.ReleaseAsync();

        using var undone = await undo;
        using var refused = await purge;
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (undone.StatusCode, refused.StatusCode));
        Assert.Equal("1:Tuần 1 2:Tuần 2", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Empty(await GetLogsAsync(user.Id, "Purged"));
    }

    [Fact]
    public async Task TC98_Khong_xoa_vinh_vien_duoc_du_lieu_dang_dung_hoac_cua_nguoi_khac()
    {
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(owner.Id, "L", ["A", "M"], ["B"]);
        var live = await SeedTreeAsync(owner.Id, "Đang dùng", ["X"]);
        var note = await SeedNoteAsync(owner.Id, null);
        var liveNote = await SeedNoteAsync(owner.Id, null);
        var log = await SeedErrorLogAsync(owner.Id, null);
        var liveLog = await SeedErrorLogAsync(owner.Id, null);
        await DeleteAsync(owner, $"/api/items/{tree["M"]}");
        await DeleteWeekAsync(owner, tree, tree.Weeks[1]);
        await DeleteAsync(owner, $"/api/roadmaps/{tree.RoadmapId}");
        await DeleteAsync(owner, $"/api/notes/{note}");
        await DeleteAsync(owner, $"/api/error-logs/{log}");

        var before = await SnapshotAsync(owner.Id);
        foreach (var path in new[]
        {
            $"roadmap/{tree.RoadmapId}", $"week/{tree.Weeks[1]}", $"item/{tree["M"]}", $"note/{note}", $"error-log/{log}",
        })
        {
            await NotFoundAsync(other, path);
        }

        foreach (var path in new[]
        {
            $"week/{live.Weeks[0]}", $"item/{live["X"]}", $"note/{liveNote}", $"error-log/{liveLog}", $"note/{Guid.NewGuid()}",
        })
        {
            await NotFoundAsync(owner, path);
        }

        await ProblemAsync(owner, HttpMethod.Delete, $"/api/trash/errorlog/{log}", HttpStatusCode.BadRequest, "validation_failed");
        Assert.Equal(before, await SnapshotAsync(owner.Id));
    }

    private async Task PurgeOkAsync(Account account, string type, Guid id)
    {
        using var res = await SendAsync(account, HttpMethod.Delete, $"/api/trash/{type}/{id}");
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
    }

    private Task NotFoundAsync(Account account, string path) =>
        ProblemAsync(account, HttpMethod.Delete, $"/api/trash/{path}", HttpStatusCode.NotFound, "not_found");
}
