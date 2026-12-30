using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// FR-19, BR-60 đến BR-63, NFR-02, TC-236 đến TC-240.
public sealed class ItemPlayTests(TrashTestBase.TrashHost host) : TrashTestBase(host)
{
    private static readonly object Body = new { results = new[] { new { key = "ma1", misses = 0 }, new { key = "ma3", misses = 2 } }, track = new[] { 0, 55, 100 } };

    [Fact]
    public async Task TC236_Luu_luot_choi_roi_doc_lai_bai_hoc_thi_thay_khong_tu_tich_bai()
    {
        // Đổi trạng thái bài khi lưu, hoặc bỏ một trong ba trường kết quả thì đỏ.
        var (user, itemId) = await SeedPlayableAsync();
        var empty = await OkAsync(user, HttpMethod.Get, $"/api/items/{itemId}");
        Assert.Equal(PlayPolicy.ToneTrack, empty.GetProperty("playKey").GetString());
        Assert.Equal(JsonValueKind.Null, empty.GetProperty("lastPlay").ValueKind);
        var roadmap = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{empty.GetProperty("roadmapId").GetGuid()}");
        Assert.Equal(PlayPolicy.ToneTrack, roadmap.GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("playKey").GetString());

        var id = Guid.CreateVersion7();
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{id}", Body);
        var detail = await OkAsync(user, HttpMethod.Get, $"/api/items/{itemId}");
        var play = detail.GetProperty("lastPlay");
        Assert.Equal(id, play.GetProperty("id").GetGuid());
        Assert.Equal(["ma1:0", "ma3:2"], play.GetProperty("results").EnumerateArray()
            .Select(r => $"{r.GetProperty("key").GetString()}:{r.GetProperty("misses").GetInt32()}"));
        Assert.Equal([0, 55, 100], play.GetProperty("track").EnumerateArray().Select(h => h.GetInt32()));
        Assert.Equal(BaseTime, play.GetProperty("finishedAt").GetDateTimeOffset());
        Assert.Equal("todo", detail.GetProperty("status").GetString());
        Assert.Equal(0, detail.GetProperty("version").GetInt32());
    }

    [Fact]
    public async Task TC237_Gui_lai_cung_ma_khong_them_luot_choi_lai_thi_lay_luot_moi_va_giu_20_luot()
    {
        // Bỏ ON CONFLICT, xếp sai thứ tự hoặc bỏ dọn lượt cũ thì đỏ.
        var (user, itemId) = await SeedPlayableAsync();
        var first = Guid.CreateVersion7();
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{first}", Body);
        var again = await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{first}", new { results = new[] { new { key = "ma1", misses = 9 } } });
        Assert.Equal(2, again.GetProperty("results").GetArrayLength());
        Assert.Equal(1, await CountAsync(itemId));

        var last = first;
        for (var i = 0; i < PlayPolicy.KeptPlaysPerItem; i++)
        {
            Advance(10); // tổng dưới 15 phút để phiên đăng nhập còn hạn
            last = Guid.CreateVersion7();
            await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{last}", new { results = new[] { new { key = "ma1", misses = 0 } } });
        }

        Assert.Equal(PlayPolicy.KeptPlaysPerItem, await CountAsync(itemId));
        await using var db = Database.CreateContext();
        Assert.False(await db.ItemPlays.AnyAsync(p => p.Id == first, Ct));
        var latest = (await OkAsync(user, HttpMethod.Get, $"/api/items/{itemId}")).GetProperty("lastPlay");
        Assert.Equal(last, latest.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, latest.GetProperty("track").ValueKind);
    }

    [Fact]
    public async Task TC238_Nguoi_khac_bai_khong_co_man_choi_va_ma_cua_nguoi_khac_deu_404()
    {
        // Thiếu lọc user_id hoặc play_key thì đỏ.
        var (owner, itemId) = await SeedPlayableAsync();
        var (other, otherItem) = await SeedPlayableAsync();
        var plain = await SeedTreeAsync(owner.Id, "Khác", ["Thường"]);
        var id = Guid.CreateVersion7();
        await OkAsync(owner, HttpMethod.Put, $"/api/items/{itemId}/plays/{id}", Body);

        (Account Who, Guid Item, Guid Play)[] calls =
            [(other, itemId, Guid.CreateVersion7()), (other, otherItem, id), (owner, plain["Thường"], Guid.CreateVersion7()), (owner, Guid.CreateVersion7(), Guid.CreateVersion7())];
        foreach (var (who, item, play) in calls)
        {
            using var res = await SendAsync(who, HttpMethod.Put, $"/api/items/{item}/plays/{play}", Body);
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        Assert.Equal(1, await CountAsync(itemId));
        Assert.Equal(0, await CountAsync(otherItem));
        Assert.Equal(0, await CountAsync(plain["Thường"]));
    }

    [Theory]
    [InlineData("{}", "results")]
    [InlineData("""{"results":[]}""", "results")]
    [InlineData("""{"results":[null]}""", "results")]
    [InlineData("""{"results":[{"key":"Ma 1","misses":0}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1\n","misses":0}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1"}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1","misses":-1}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1","misses":100}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1","misses":0},{"key":"ma1","misses":1}]}""", "results")]
    [InlineData("""{"results":[{"key":"ma1","misses":0}],"track":[5]}""", "track")]
    [InlineData("""{"results":[{"key":"ma1","misses":0}],"track":[5,101]}""", "track")]
    [InlineData("""{"results":[{"key":"ma1","misses":0}],"track":[-1,5]}""", "track")]
    public async Task TC239_Du_lieu_sai_thi_400_va_khong_luu(string json, string field)
    {
        var (user, itemId) = await SeedPlayableAsync();
        using var res = await SendAsync(
            user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", JsonSerializer.Deserialize<JsonElement>(json));
        var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.Equal([field], problem.GetProperty("errors").EnumerateObject().Select(e => e.Name));
        Assert.Equal(0, await CountAsync(itemId));
    }

    [Fact]
    public async Task TC240_Bai_vao_thung_rac_thi_khong_luu_duoc_khoi_phuc_thi_con_luot_xoa_han_thi_mat()
    {
        var (user, itemId) = await SeedPlayableAsync();
        var id = Guid.CreateVersion7();
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{id}", Body);

        await DeleteAsync(user, $"/api/items/{itemId}");
        using (var res = await SendAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{Guid.CreateVersion7()}", Body))
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
        }

        await RestoreOkAsync(user, "item", itemId);
        var detail = await OkAsync(user, HttpMethod.Get, $"/api/items/{itemId}");
        Assert.Equal(id, detail.GetProperty("lastPlay").GetProperty("id").GetGuid());

        await DeleteAsync(user, $"/api/items/{itemId}");
        await OkAsync(user, HttpMethod.Delete, $"/api/trash/item/{itemId}");
        Assert.Equal(0, await CountAsync(itemId));
    }

    [Fact]
    public async Task Enrolled_item_with_null_play_key_recovers_game_from_template_and_heals_on_save()
    {
        var user = await AddAccountAsync();
        using var createRes = await SendAsync(
            user, HttpMethod.Post, "/api/roadmaps/from-template", new { templateId = "chinese" });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var roadmapId = created.GetProperty("id").GetGuid();

        var roadmapBefore = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{roadmapId}");
        var itemId = roadmapBefore.GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("id").GetGuid();

        // Giả lập lộ trình đã tạo trước khi trò chơi được gắn vào mẫu.
        await using (var db = Database.CreateContext())
        {
            await db.Items.Where(i => i.Id == itemId)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.PlayKey, (string?)null), Ct);
        }

        var roadmapAfter = await OkAsync(user, HttpMethod.Get, $"/api/roadmaps/{roadmapId}");
        Assert.Equal(
            PlayPolicy.ToneTrack,
            roadmapAfter.GetProperty("weeks")[0].GetProperty("items")[0].GetProperty("playKey").GetString());

        var detail = await OkAsync(user, HttpMethod.Get, $"/api/items/{itemId}");
        Assert.Equal(PlayPolicy.ToneTrack, detail.GetProperty("playKey").GetString());

        var playId = Guid.CreateVersion7();
        await OkAsync(user, HttpMethod.Put, $"/api/items/{itemId}/plays/{playId}", Body);
        Assert.Equal(1, await CountAsync(itemId));

        await using (var db = Database.CreateContext())
        {
            var healed = await db.Items.AsNoTracking().Where(i => i.Id == itemId).Select(i => i.PlayKey).FirstAsync(Ct);
            Assert.Equal(PlayPolicy.ToneTrack, healed);
        }
    }

    private async Task<(Account User, Guid ItemId)> SeedPlayableAsync()
    {
        var user = await AddAccountAsync();
        var tree = await SeedTreeAsync(user.Id, "Tiếng Trung", ["Bốn thanh"]);
        var itemId = tree["Bốn thanh"];
        await using var db = Database.CreateContext();
        await db.Items.Where(i => i.Id == itemId)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.PlayKey, PlayPolicy.ToneTrack), Ct);
        return (user, itemId);
    }

    private async Task<int> CountAsync(Guid itemId)
    {
        await using var db = Database.CreateContext();
        return await db.ItemPlays.CountAsync(p => p.ItemId == itemId, Ct);
    }
}
