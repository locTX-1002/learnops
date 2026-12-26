using System.Net;
using System.Text.Json;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// FR-13, FR-14, UC-04 A2, UC-06, BR-19, BR-23, TC-61, TC-98, TC-111, TC-118, TC-163, TC-165, TC-181, TC-185, TC-192, TC-198, TC-199, TC-200, TC-202.
public sealed class UndoTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC61_TC185_Hoan_tac_ghi_chu_va_loi_giu_lien_ket_phien_ban_va_khong_lo_noi_dung()
    {
        // Đổi updated_at/row_version, mất tag, mất liên kết hoặc ghi nội dung vào nhật ký thì đỏ.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"]);
        var note = await SeedNoteAsync(user.Id, tree["M"], "TieuDeBiMat");
        var log = await SeedErrorLogAsync(user.Id, tree["M"], "TrieuChungBiMat", "tag-a", "tag-b");

        await UndoOkAsync(user, await DeleteAsync(user, $"/api/notes/{note}"));
        await UndoOkAsync(user, await DeleteAsync(user, $"/api/error-logs/{log}"));

        var n = await GetNoteAsync(note);
        Assert.Equal((null, null, tree["M"], 3, Yesterday), (n.DeletedAt, n.DeletedBatchId, n.ItemId, n.RowVersion, n.UpdatedAt));
        var e = await GetErrorLogAsync(log);
        Assert.Equal((null, null, tree["M"], 3, Yesterday), (e.DeletedAt, e.DeletedBatchId, e.ItemId, e.RowVersion, e.UpdatedAt));
        var detail = await OkAsync(user, HttpMethod.Get, $"/api/error-logs/{log}");
        Assert.Equal(2, detail.GetProperty("tags").GetArrayLength());

        var logs = await GetLogsAsync(user.Id);
        Assert.Equal(["Deleted", "Restored", "Deleted", "Restored"], logs.Select(a => a.Action.ToString()));
        Assert.DoesNotContain(logs, a => $"{a.Before}{a.After}".Contains("BiMat", StringComparison.Ordinal));
        Assert.DoesNotContain(Host.Logs.Lines, l => l.Contains("BiMat", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC118_Han_hoan_tac_tinh_ca_giay_thu_15_va_qua_mot_phan_nghin_thi_410()
    {
        // Mốc biên: đúng 15,000 giây còn nhận, 15,001 giây trả 410 và dữ liệu không đổi.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"], ["C"]);

        var first = await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        Advance(15);
        await UndoOkAsync(user, first);
        Assert.Equal("1:Tuần 1 2:Tuần 2 3:Tuần 3", await WeekLayoutAsync(tree.RoadmapId));

        var second = await DeleteWeekAsync(user, tree, tree.Weeks[0]);
        Advance(15.001);
        var before = await SnapshotAsync(user.Id);
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/batches/{second}/undo", HttpStatusCode.Gone, "undo_expired");
        Assert.Equal(before, await SnapshotAsync(user.Id));
    }

    [Fact]
    public async Task TC118_Cho_khoa_qua_han_van_tinh_theo_luc_nhan_request()
    {
        // Lấy giờ sau khi có khóa thì request gửi đúng hạn bị từ chối oan.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A", "B"]);
        var batch = await DeleteAsync(user, $"/api/items/{tree["A"]}");
        Advance(14);

        await using var hold = await HoldRowAsync("roadmaps", tree.RoadmapId);
        var undo = UndoAsync(user, batch);
        await WaitForBlockedAsync(hold.Pid, "roadmaps", 1, undo);
        Advance(60);
        await hold.ReleaseAsync();

        using var res = await undo;
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
    }

    [Fact]
    public async Task TC111_TC202_Hoan_tac_xoa_tuan_da_chuyen_muc_tra_muc_ve_dung_thu_tu_va_tang_phien_ban()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M1"], ["M2", "M3"], ["M4"]);
        var batch = await DeleteWeekAsync(user, tree, tree.Weeks[1], $"itemsAction=move&targetWeekId={tree.Weeks[0]}");
        Assert.Equal("1:M1 2:M2 3:M3", await LayoutAsync(tree.Weeks[0]));

        Advance(5);
        await UndoOkAsync(user, batch);

        Assert.Equal("1:Tuần 1 2:Tuần 2 3:Tuần 3", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Equal("1:M1", await LayoutAsync(tree.Weeks[0]));
        Assert.Equal("1:M2 2:M3", await LayoutAsync(tree.Weeks[1]));
        var moved = await GetItemAsync(tree["M2"]);
        Assert.Equal((2, null, null, null), (moved.RowVersion, moved.MovedBatchId, moved.PrevWeekId, moved.PrevPosition));
        Assert.Equal(0, (await GetItemAsync(tree["M1"])).RowVersion);
        var roadmap = await GetRoadmapAsync(tree.RoadmapId);
        Assert.Equal((2, BaseTime.AddSeconds(5)), (roadmap.StructureVersion, roadmap.UpdatedAt));

        // Tab giữ phiên bản lúc mục còn ở tuần tạm phải nhận 409, không ghi đè.
        using var stale = await SendAsync(user, HttpMethod.Patch, $"/api/items/{tree["M2"]}", new { title = "Cũ", version = 1 });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }

    [Fact]
    public async Task TC163_Hoan_tac_muc_lo_trinh_va_tuan_gan_lai_dung_lien_ket_cu()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "N"], ["P"]);
        var n1 = await SeedNoteAsync(user.Id, tree["M"]);
        var n2 = await SeedNoteAsync(user.Id, tree["M"]);
        var n3 = await SeedNoteAsync(user.Id, tree["N"]);
        var e1 = await SeedErrorLogAsync(user.Id, tree["M"]);
        var e2 = await SeedErrorLogAsync(user.Id, tree["P"]);

        await UndoOkAsync(user, await DeleteAsync(user, $"/api/items/{tree["M"]}"));
        await AssertLinkedAsync();
        await UndoOkAsync(user, await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}"));
        await AssertLinkedAsync();
        await UndoOkAsync(user, await DeleteWeekAsync(user, tree, tree.Weeks[1]));
        await AssertLinkedAsync();
        Assert.Equal("1:P", await LayoutAsync(tree.Weeks[1]));

        async Task AssertLinkedAsync()
        {
            foreach (var (id, item) in new[] { (n1, "M"), (n2, "M"), (n3, "N") })
            {
                var n = await GetNoteAsync(id);
                Assert.Equal((tree[item], null, null, null, 3, Yesterday), (n.ItemId, n.UnlinkedBatchId, n.PrevItemId, n.UnlinkedAt, n.RowVersion, n.UpdatedAt));
            }

            foreach (var (id, item) in new[] { (e1, "M"), (e2, "P") })
            {
                var e = await GetErrorLogAsync(id);
                Assert.Equal((tree[item], null, null, null, 3, Yesterday), (e.ItemId, e.UnlinkedBatchId, e.PrevItemId, e.UnlinkedAt, e.RowVersion, e.UpdatedAt));
            }
        }
    }

    [Fact]
    public async Task TC163d_Hoan_tac_khong_keo_lai_ghi_chu_da_gan_muc_khac_hoac_da_xoa_rieng()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "N"]);
        var n1 = await SeedNoteAsync(user.Id, tree["M"]);
        var n2 = await SeedNoteAsync(user.Id, tree["M"]);
        var batch = await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await OkAsync(user, HttpMethod.Put, $"/api/notes/{n1}", new { title = "x", contentMd = "y", itemId = tree["N"], version = 3 });
        await DeleteAsync(user, $"/api/notes/{n2}");

        await UndoOkAsync(user, batch);

        Assert.Equal(tree["N"], (await GetNoteAsync(n1)).ItemId);
        var trashed = await GetNoteAsync(n2);
        Assert.NotNull(trashed.DeletedAt);
        Assert.Null(trashed.ItemId);
    }

    [Fact]
    public async Task TC165_Hoan_tac_ghi_chu_khi_muc_da_xoa_thi_bo_lien_ket()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"]);
        var note = await SeedNoteAsync(user.Id, tree["M"]);
        var log = await SeedErrorLogAsync(user.Id, tree["M"]);
        var noteBatch = await DeleteAsync(user, $"/api/notes/{note}");
        var logBatch = await DeleteAsync(user, $"/api/error-logs/{log}");
        await DeleteAsync(user, $"/api/items/{tree["M"]}");

        await UndoOkAsync(user, noteBatch);
        await UndoOkAsync(user, logBatch);

        var n = await GetNoteAsync(note);
        Assert.Equal((null, null), (n.DeletedAt, n.ItemId));
        var e = await GetErrorLogAsync(log);
        Assert.Equal((null, null), (e.DeletedAt, e.ItemId));
    }

    [Fact]
    public async Task TC181_Hoan_tac_lo_trinh_khong_keo_tuan_muc_da_xoa_tu_truoc_va_giu_thu_tu()
    {
        var user = await AddAccountAsync();
        var l1 = await SeedTreeAsync(user.Id, "L1", ["A", "M"], ["W"], ["C"]);
        await DeleteAsync(user, $"/api/items/{l1["M"]}");
        await DeleteWeekAsync(user, l1, l1.Weeks[1]);
        var updatedAt = (await GetRoadmapAsync(l1.RoadmapId)).UpdatedAt;
        Advance(5);

        await UndoOkAsync(user, await DeleteAsync(user, $"/api/roadmaps/{l1.RoadmapId}"));

        Assert.Equal("1:Tuần 1 2:Tuần 3", await WeekLayoutAsync(l1.RoadmapId));
        Assert.Equal("1:A", await LayoutAsync(l1.Weeks[0]));
        Assert.Equal("1:C", await LayoutAsync(l1.Weeks[2]));
        Assert.NotNull((await GetItemAsync(l1["M"])).DeletedAt);
        Assert.NotNull((await GetItemAsync(l1["W"])).DeletedAt);
        Assert.Equal(updatedAt, (await GetRoadmapAsync(l1.RoadmapId)).UpdatedAt);
    }

    [Fact]
    public async Task TC192_Tuan_da_doi_cau_truc_hoac_muc_mat_tuan_thi_409_va_khong_doi_du_lieu()
    {
        var user = await AddAccountAsync();
        var a = await SeedTreeAsync(user.Id, "A", ["A1"], ["A2"], ["A3"]);
        var weekBatch = await DeleteWeekAsync(user, a, a.Weeks[1]);
        await OkAsync(user, HttpMethod.Post, $"/api/roadmaps/{a.RoadmapId}/weeks", new { name = "Mới", structureVersion = 1 });

        var b = await SeedTreeAsync(user.Id, "B", ["B1"], ["B2"], ["B3"]);
        var itemBatch = await DeleteAsync(user, $"/api/items/{b["B2"]}");
        await DeleteWeekAsync(user, b, b.Weeks[1]);

        var before = await SnapshotAsync(user.Id);
        foreach (var batch in new[] { weekBatch, itemBatch })
        {
            await ProblemAsync(user, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.Conflict, "undo_conflict");
        }

        Assert.Equal(before, await SnapshotAsync(user.Id));
        await RestoreOkAsync(user, "week", a.Weeks[1]);
        await RestoreOkAsync(user, "item", b["B2"]);
    }

    [Fact]
    public async Task TC192_Hoan_tac_lap_lai_ke_ca_qua_han_van_204_va_khong_ghi_them()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"], ["C"]);
        var batch = await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        await UndoOkAsync(user, batch);
        var after = await SnapshotAsync(user.Id);

        await UndoOkAsync(user, batch);
        Advance(240);
        await UndoOkAsync(user, batch);

        Assert.Equal(after, await SnapshotAsync(user.Id));
        Assert.Single(await GetLogsAsync(user.Id, "Restored"));
    }

    [Theory]
    [InlineData("week")]
    [InlineData("item")]
    [InlineData("roadmap")]
    [InlineData("note")]
    [InlineData("error-log")]
    public async Task TC192d_Hai_lan_hoan_tac_cung_luc_deu_204_va_chi_ghi_mot_lan(string type)
    {
        // Giữ khóa để cả hai request cùng qua bước tìm lô rồi mới chạy tiếp; bỏ kiểm lại sau khóa thì có hai dòng nhật ký.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"], ["C"]);
        var note = await SeedNoteAsync(user.Id, null);
        var log = await SeedErrorLogAsync(user.Id, null);
        var (batch, table, row) = type switch
        {
            "week" => (await DeleteWeekAsync(user, tree, tree.Weeks[1]), "roadmaps", tree.RoadmapId),
            "item" => (await DeleteAsync(user, $"/api/items/{tree["B"]}"), "roadmaps", tree.RoadmapId),
            "roadmap" => (await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}"), "roadmaps", tree.RoadmapId),
            "note" => (await DeleteAsync(user, $"/api/notes/{note}"), "notes", note),
            _ => (await DeleteAsync(user, $"/api/error-logs/{log}"), "error_logs", log),
        };

        await using var hold = await HoldRowAsync(table, row);
        var first = UndoAsync(user, batch);
        var blocked = await WaitForBlockedAsync(hold.Pid, table, 1, first);
        var second = UndoAsync(user, batch);

        // Request thứ hai xếp hàng sau request thứ nhất trên cùng dòng.
        await WaitForBlockedAsync(blocked[0], table, 1, first, second);
        await hold.ReleaseAsync();

        using var r1 = await first;
        using var r2 = await second;
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NoContent), (r1.StatusCode, r2.StatusCode));
        Assert.Single(await GetLogsAsync(user.Id, "Restored"));
        Assert.Equal("1:Tuần 1 2:Tuần 2 3:Tuần 3", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Equal("1:B", await LayoutAsync(tree.Weeks[1]));
    }

    [Fact]
    public async Task TC198_Hoan_tac_tuan_giu_ban_sua_va_khong_keo_muc_da_chuyen_hoac_da_xoa()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["K"], ["M1", "M2", "M3", "M4"], ["T1"]);
        var batch = await DeleteWeekAsync(user, tree, tree.Weeks[1], $"itemsAction=move&targetWeekId={tree.Weeks[0]}");
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["M1"]}", new { title = "M1 mới", version = 1 });
        await OkAsync(user, HttpMethod.Post, $"/api/items/{tree["M2"]}/move", new { targetWeekId = tree.Weeks[2], position = 1, version = 1 });
        await DeleteAsync(user, $"/api/items/{tree["M3"]}");
        await OkAsync(user, HttpMethod.Patch, $"/api/items/{tree["M4"]}", new { status = "done", version = 1 });

        await UndoOkAsync(user, batch);

        Assert.Equal("1:Tuần 1 2:Tuần 2 3:Tuần 3", await WeekLayoutAsync(tree.RoadmapId));
        Assert.Equal("1:K", await LayoutAsync(tree.Weeks[0]));
        Assert.Equal("1:M1 mới 2:M4", await LayoutAsync(tree.Weeks[1]));
        Assert.Equal("1:M2 2:T1", await LayoutAsync(tree.Weeks[2]));
        Assert.Equal(ItemStatus.Done, (await GetItemAsync(tree["M4"])).Status);
        Assert.NotNull((await GetItemAsync(tree["M3"])).DeletedAt);
    }

    [Fact]
    public async Task TC198_Hoan_tac_tuan_danh_so_lien_lai_tuan_da_nhan_tam_cac_muc()
    {
        // T1 đứng sau các mục nhận tạm nên khi chúng về tuần cũ thì tuần này hở số nếu không đánh lại.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["K"], ["M1", "M2"], ["T1"]);
        var batch = await DeleteWeekAsync(user, tree, tree.Weeks[1], $"itemsAction=move&targetWeekId={tree.Weeks[0]}");
        await OkAsync(user, HttpMethod.Post, $"/api/items/{tree["T1"]}/move", new { targetWeekId = tree.Weeks[0], position = 4, version = 0 });
        Assert.Equal("1:K 2:M1 3:M2 4:T1", await LayoutAsync(tree.Weeks[0]));
        var version = (await GetItemAsync(tree["T1"])).RowVersion;

        await UndoOkAsync(user, batch);

        Assert.Equal("1:K 2:T1", await LayoutAsync(tree.Weeks[0]));
        Assert.Equal("1:M1 2:M2", await LayoutAsync(tree.Weeks[1]));
        Assert.Equal(version, (await GetItemAsync(tree["T1"])).RowVersion);
    }

    [Fact]
    public async Task TC199_Hoan_tac_muc_luon_giu_vi_tri_lien_nhau()
    {
        var user = await AddAccountAsync();
        var a = await SeedTreeAsync(user.Id, "A", ["M1", "M2", "M3"]);
        var third = await DeleteAsync(user, $"/api/items/{a["M3"]}");
        var second = await DeleteAsync(user, $"/api/items/{a["M2"]}");
        await UndoOkAsync(user, third);
        Assert.Equal("1:M1 2:M3", await LayoutAsync(a.Weeks[0]));
        await UndoOkAsync(user, second);
        Assert.Equal("1:M1 2:M2 3:M3", await LayoutAsync(a.Weeks[0]));

        var b = await SeedTreeAsync(user.Id, "B", ["N1", "N2", "N3"], ["K"]);
        var first = await DeleteAsync(user, $"/api/items/{b["N1"]}");
        await OkAsync(user, HttpMethod.Post, $"/api/items/{b["N3"]}/move", new { targetWeekId = b.Weeks[1], position = 1, version = 0 });
        await UndoOkAsync(user, first);
        Assert.Equal("1:N1 2:N2", await LayoutAsync(b.Weeks[0]));
        Assert.Equal(0, (await GetItemAsync(b["N2"])).RowVersion);
    }

    [Theory]
    [InlineData("notes", true)]
    [InlineData("notes", false)]
    [InlineData("error-logs", true)]
    [InlineData("error-logs", false)]
    public async Task TC200_Tu_luu_dan_xen_hoan_tac_muc_van_gan_lai_ca_hai_thu_tu(string kind, bool saveFirst)
    {
        // Lọc deleted_at trong câu khóa mục thì tự lưu không chờ Hoàn tác và mất liên kết.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M"]);
        var isNote = kind == "notes";
        var id = isNote ? await SeedNoteAsync(user.Id, tree["M"]) : await SeedErrorLogAsync(user.Id, tree["M"]);
        var batch = await DeleteAsync(user, $"/api/items/{tree["M"]}");
        object body = isNote
            ? new { title = "Mới", contentMd = "Mới", itemId = tree["M"], version = 3 }
            : new { symptom = "Mới", tags = Array.Empty<string>(), itemId = tree["M"], version = 3 };
        var table = isNote ? "notes" : "error_logs";

        // Giữ dòng ghi chú/lỗi: request đi trước đã khóa mục rồi mới kẹt ở đây, request đi sau kẹt ở mục.
        await using var hold = await HoldRowAsync(table, id);
        Task<HttpResponseMessage> Save() => SendAsync(user, HttpMethod.Put, $"/api/{kind}/{id}", body);
        var first = saveFirst ? Save() : UndoAsync(user, batch);
        var blocked = await WaitForBlockedAsync(hold.Pid, table, 1, first);
        var second = saveFirst ? UndoAsync(user, batch) : Save();
        await WaitForBlockedAsync(blocked[0], "items", 1, first, second);
        await hold.ReleaseAsync();

        using var r1 = await first;
        using var r2 = await second;
        Assert.True(r1.IsSuccessStatusCode && r2.IsSuccessStatusCode, $"{r1.StatusCode}, {r2.StatusCode}");
        if (isNote)
        {
            var n = await GetNoteAsync(id);
            Assert.Equal((tree["M"], "Mới"), (n.ItemId, n.ContentMd));
        }
        else
        {
            var e = await GetErrorLogAsync(id);
            Assert.Equal((tree["M"], "Mới"), (e.ItemId, e.Symptom));
        }
    }

    [Fact]
    public async Task TC98_Hoan_tac_lo_cua_nguoi_khac_va_lo_khong_co_tra_404_giong_nhau()
    {
        var owner = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(owner.Id, "L", ["M"], ["N"]);
        var note = await SeedNoteAsync(owner.Id, null);
        var log = await SeedErrorLogAsync(owner.Id, null);
        var gone = await DeleteAsync(owner, $"/api/items/{tree["M"]}");
        await UndoOkAsync(owner, gone);
        Guid[] batches =
        [
            Guid.NewGuid(),
            gone,
            await DeleteAsync(owner, $"/api/items/{tree["M"]}"),
            await DeleteWeekAsync(owner, tree, tree.Weeks[1]),
            await DeleteAsync(owner, $"/api/notes/{note}"),
            await DeleteAsync(owner, $"/api/error-logs/{log}"),
            await DeleteAsync(owner, $"/api/roadmaps/{tree.RoadmapId}"),
        ];

        var before = await SnapshotAsync(owner.Id);
        var bodies = new HashSet<string>();
        foreach (var batch in batches)
        {
            var problem = await ProblemAsync(other, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.NotFound, "not_found");
            bodies.Add($"{problem.GetProperty("title")}|{problem.GetProperty("detail")}");
        }

        Assert.Single(bodies);
        Assert.Equal(before, await SnapshotAsync(owner.Id));
    }

    [Fact]
    public async Task Khoi_phuc_tu_thung_rac_khong_tinh_la_da_hoan_tac()
    {
        // Nhật ký via=trash cùng mã lô: hoàn tác sau đó phải là 404, không phải 204.
        var user = await AddAccountAsync();
        var note = await SeedNoteAsync(user.Id, null);
        var batch = await DeleteAsync(user, $"/api/notes/{note}");
        await RestoreOkAsync(user, "note", note);
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.NotFound, "not_found");
    }

    [Fact]
    public async Task TC192b_Lo_trinh_da_xoa_thi_hoan_tac_muc_tra_409()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "N"]);
        var batch = await DeleteAsync(user, $"/api/items/{tree["M"]}");
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        await ProblemAsync(user, HttpMethod.Post, $"/api/trash/batches/{batch}/undo", HttpStatusCode.Conflict, "undo_conflict");
    }
}
