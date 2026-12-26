using System.Net;
using System.Text.Json;

namespace LearnOps.Api.Tests;

// FR-13, UC-06, BR-19, TC-98, TC-186, TC-194.
public sealed class TrashTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    [Fact]
    public async Task TC186_TC194_Danh_sach_chi_co_dong_goc_dung_thu_tu_so_dem_va_ngay_xoa_han()
    {
        var user = await AddAccountAsync();
        var other = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["M", "A", "B"], ["C", "D"], ["E"]);
        var note = await SeedNoteAsync(user.Id, null, title: null, content: "\n# Dòng đầu\nDòng hai");
        await DeleteAsync(other, $"/api/notes/{await SeedNoteAsync(other.Id, null)}");

        await DeleteAsync(user, $"/api/items/{tree["M"]}");
        Advance(1);
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");
        Advance(1);
        await DeleteAsync(user, $"/api/notes/{note}");

        var list = await OkAsync(user, HttpMethod.Get, "/api/trash");
        var items = list.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["note", "roadmap", "item"], items.Select(i => i.GetProperty("type").GetString()));
        Assert.Equal([note, tree.RoadmapId, tree["M"]], items.Select(i => i.GetProperty("id").GetGuid()));
        Assert.Equal(["Dòng đầu", "L", "M"], items.Select(i => i.GetProperty("title").GetString()));
        Assert.Equal([null, 5, null], Counts("childCount"));
        Assert.Equal([null, 3, null], Counts("purgeWeekCount"));
        Assert.Equal([null, 6, null], Counts("purgeItemCount"));
        Assert.Equal(BaseTime.AddSeconds(1), items[1].GetProperty("deletedAt").GetDateTimeOffset());
        Assert.Equal(BaseTime.AddSeconds(1).AddDays(30), items[1].GetProperty("purgeAt").GetDateTimeOffset());
        Assert.Equal(JsonValueKind.Null, list.GetProperty("nextCursor").ValueKind);

        // Từng trang một dòng: đủ, không lặp, không sót.
        Assert.Equal([note, tree.RoadmapId, tree["M"]], await ReadAllAsync(user, 1));

        List<int?> Counts(string name) =>
            [.. items.Select(i => i.GetProperty(name) is { ValueKind: JsonValueKind.Number } n ? n.GetInt32() : (int?)null)];
    }

    [Fact]
    public async Task TC186_Tuan_co_so_muc_rieng_va_tuan_khong_ten_tra_null()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B", "C", "D"]);
        await OkAsync(user, HttpMethod.Patch, $"/api/weeks/{tree.Weeks[1]}", new { name = (string?)null, version = 0 });
        await DeleteAsync(user, $"/api/items/{tree["B"]}");
        Advance(1);
        await DeleteWeekAsync(user, tree, tree.Weeks[1]);

        var week = (await OkAsync(user, HttpMethod.Get, "/api/trash?type=week")).GetProperty("items").EnumerateArray().Single();
        Assert.Equal(JsonValueKind.Null, week.GetProperty("title").ValueKind);
        Assert.Equal(2, week.GetProperty("childCount").GetInt32());
        Assert.Equal(3, week.GetProperty("purgeItemCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, week.GetProperty("purgeWeekCount").ValueKind);
    }

    [Fact]
    public async Task TC186_Trang_co_nhieu_loai_xoa_cung_thoi_diem_khong_lap_khong_sot()
    {
        // Cùng deleted_at thì chỉ còn id phân thứ tự; trộn ba nguồn sai sẽ lặp hoặc sót ở ranh giới trang.
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A", "B", "C"], ["D"]);
        var expected = new List<Guid>();
        foreach (var title in new[] { "A", "B", "C" })
        {
            await DeleteAsync(user, $"/api/items/{tree[title]}");
            expected.Add(tree[title]);
            var note = await SeedNoteAsync(user.Id, null);
            await DeleteAsync(user, $"/api/notes/{note}");
            var log = await SeedErrorLogAsync(user.Id, null);
            await DeleteAsync(user, $"/api/error-logs/{log}");
            expected.AddRange([note, log]);
        }

        foreach (var limit in new[] { 1, 2, 4, 50 })
        {
            var all = await ReadAllAsync(user, limit);
            Assert.Equal(expected.Order(), all.Order());
        }
    }

    [Fact]
    public async Task TC186_Loc_theo_loai_va_tieu_de_loi_cat_200()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "L", ["A"], ["B"]);
        var note = await SeedNoteAsync(user.Id, null);
        var log = await SeedErrorLogAsync(user.Id, null, new string('x', 199) + "😀đuôi");
        await DeleteAsync(user, $"/api/items/{tree["A"]}");
        await DeleteWeekAsync(user, tree, tree.Weeks[1]);
        await DeleteAsync(user, $"/api/notes/{note}");
        await DeleteAsync(user, $"/api/error-logs/{log}");
        await DeleteAsync(user, $"/api/roadmaps/{tree.RoadmapId}");

        foreach (var (type, id) in new[]
        {
            ("roadmap", tree.RoadmapId), ("week", tree.Weeks[1]), ("item", tree["A"]), ("note", note), ("error-log", log),
        })
        {
            var row = (await OkAsync(user, HttpMethod.Get, $"/api/trash?type={type}")).GetProperty("items").EnumerateArray().Single();
            Assert.Equal((type, id), (row.GetProperty("type").GetString(), row.GetProperty("id").GetGuid()));
            if (type == "error-log")
            {
                Assert.Equal(new string('x', 199), row.GetProperty("title").GetString());
            }
        }
    }

    [Theory]
    [InlineData("type=Roadmap", "type")]
    [InlineData("type=0", "type")]
    [InlineData("type=error_log", "type")]
    [InlineData("limit=0", "limit")]
    [InlineData("limit=51", "limit")]
    [InlineData("limit=abc", "limit")]
    [InlineData("cursor=hong", "cursor")]
    public async Task TC186_Tham_so_sai_tra_400_dung_truong(string query, string field)
    {
        var user = await AddAccountAsync();
        var problem = await ProblemAsync(user, HttpMethod.Get, $"/api/trash?{query}", HttpStatusCode.BadRequest, "validation_failed");
        Assert.Equal([field], problem.GetProperty("errors").EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public async Task Thung_rac_yeu_cau_dang_nhap()
    {
        using var client = Host.Api.CreateBffClient(clientIp: "10.27.0.3");
        var id = Guid.NewGuid();
        foreach (var (method, path) in new[]
        {
            (HttpMethod.Get, "/api/trash"),
            (HttpMethod.Post, $"/api/trash/batches/{id}/undo"),
            (HttpMethod.Post, $"/api/trash/note/{id}/restore"),
            (HttpMethod.Delete, $"/api/trash/note/{id}"),
        })
        {
            using var request = new HttpRequestMessage(method, path);
            using var res = await client.SendAsync(request, Ct);
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }
    }

    private async Task<List<Guid>> ReadAllAsync(Account user, int limit)
    {
        var ids = new List<Guid>();
        string? cursor = null;
        do
        {
            var page = await OkAsync(user, HttpMethod.Get, $"/api/trash?limit={limit}&cursor={cursor}");
            var items = page.GetProperty("items").EnumerateArray().ToList();
            Assert.InRange(items.Count, 1, limit);
            ids.AddRange(items.Select(i => i.GetProperty("id").GetGuid()));
            cursor = page.GetProperty("nextCursor").GetString();
        }
        while (cursor is not null && ids.Count < 100);

        return ids;
    }
}
