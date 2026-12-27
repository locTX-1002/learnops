using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-05, FR-13, UC-05, UC-06, BR-06, BR-19, BR-23, BR-34, NFR-02, NFR-07.
public sealed class NoteTests : IClassFixture<NoteTests.NoteHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly NoteHost host;

    public NoteTests(NoteHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC25_Tao_va_tu_luu_giu_nguyen_tung_byte_markdown_script_crlf_tab_emoji()
    {
        // Đổi chuẩn hóa hoặc cắt khoảng trắng contentMd thì byte trả về lệch và test đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var title = $"Ghi chú riêng tư {Guid.NewGuid():N}";
        var initial = "<script>alert(1)</script>\r\n\tDòng có emoji 😀🚀   ";
        var updated = "## Sau\r\n<img src=x onerror=alert(2)>\r\n\tTab\tcuối 😀   \r\n";

        var logsBefore = host.Logs.Lines.Count;
        Guid noteId;
        using (var createRes = await PostNoteAsync(token, title, initial, itemId: null))
        {
            Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
            var body = await createRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            noteId = body.GetProperty("id").GetGuid();
            Assert.Equal($"/api/notes/{noteId}", createRes.Headers.Location?.OriginalString);
            Assert.Equal(0, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        }

        using (var get1 = await GetNoteAsync(token, noteId))
        {
            Assert.Equal(HttpStatusCode.OK, get1.StatusCode);
            var body = await get1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(Encoding.UTF8.GetBytes(initial), Encoding.UTF8.GetBytes(body.GetProperty("contentMd").GetString()!));
            Assert.Equal(title, body.GetProperty("title").GetString());
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var saveRes = await PutNoteAsync(token, noteId, title, updated, itemId: null, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, saveRes.StatusCode);
            var body = await saveRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime.AddMinutes(2), body.GetProperty("updatedAt").GetDateTimeOffset());
            Assert.False(body.TryGetProperty("contentMd", out _));
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Equal(Encoding.UTF8.GetBytes(updated), Encoding.UTF8.GetBytes(stored.ContentMd));
            Assert.Equal(1, stored.RowVersion);
        }

        using (var get2 = await GetNoteAsync(token, noteId))
        {
            var body = await get2.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(Encoding.UTF8.GetBytes(updated), Encoding.UTF8.GetBytes(body.GetProperty("contentMd").GetString()!));
        }

        // NFR-07: không ghi tiêu đề hoặc nội dung ghi chú vào log.
        Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line =>
            line.Contains(title, StringComparison.Ordinal)
            || line.Contains("alert(1)", StringComparison.Ordinal)
            || line.Contains("alert(2)", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC164_Gui_lai_dung_noi_dung_version_cu_va_khoang_trang_thua_tra_200_khac_tra_409()
    {
        // Đổi bỏ nhánh giống hệt hoặc không chuẩn hóa tiêu đề khi so giống hệt thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Mục liên kết");
        var noteId = await SeedNoteAsync(user.Id, "Tiêu đề 7", "Nội dung 7", itemId, rowVersion: 7, updatedAt: BaseTime);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var saved = await PutNoteAsync(token, noteId, "Tiêu đề 8", "Nội dung 8", itemId, version: 7))
        {
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var body = await saved.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(8, body.GetProperty("version").GetInt32());
        }

        // Giả lập mất phản hồi: gửi lại đúng nội dung v8 nhưng vẫn mang version 7 và khoảng trắng thừa ở tiêu đề.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var retry = await PutNoteAsync(token, noteId, "  Tiêu đề 8  ", "Nội dung 8", itemId, version: 7))
        {
            Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
            var body = await retry.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(8, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime.AddMinutes(1), body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        // Lưu không đổi gì với version hiện tại cũng không tăng version hay đổi updated_at.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        using (var same = await PutNoteAsync(token, noteId, "Tiêu đề 8", "Nội dung 8", itemId, version: 8))
        {
            Assert.Equal(HttpStatusCode.OK, same.StatusCode);
            var body = await same.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(8, body.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime.AddMinutes(1), body.GetProperty("updatedAt").GetDateTimeOffset());
        }

        // Gửi nội dung khác với version 7 phải trả 409 kèm bản máy chủ.
        using (var conflict = await PutNoteAsync(token, noteId, "Tiêu đề khác", "Nội dung khác", itemId, version: 7))
        {
            var body = await ProblemAssert.IsAsync(conflict, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal("Dữ liệu vừa thay đổi ở nơi khác", body.GetProperty("title").GetString());
            Assert.Equal(8, body.GetProperty("currentVersion").GetInt32());
            var server = body.GetProperty("server");
            Assert.Equal("Tiêu đề 8", server.GetProperty("title").GetString());
            Assert.Equal("Nội dung 8", server.GetProperty("contentMd").GetString());
            Assert.Equal(itemId, server.GetProperty("itemId").GetGuid());
            Assert.Equal("Mục liên kết", server.GetProperty("itemTitle").GetString());
            Assert.Equal(8, server.GetProperty("version").GetInt32());
            Assert.Equal(BaseTime.AddMinutes(1), server.GetProperty("updatedAt").GetDateTimeOffset());
        }

        await using var db = database.CreateContext();
        var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
        Assert.Equal(8, stored.RowVersion);
        Assert.Equal(BaseTime.AddMinutes(1), stored.UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == noteId, Ct));
    }

    [Fact]
    public async Task TC165_Xoa_muc_truoc_khi_tao_va_tu_luu_ghi_chu_cho_khoa_khong_gan_vao_muc_da_xoa()
    {
        // Đổi bỏ FOR SHARE trên items hoặc trả 400 ở PUT khi mục đã xóa thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemForPost = await SeedItemAsync(user.Id, "Mục sắp xóa POST");
        var itemForPut = await SeedItemAsync(user.Id, "Mục sắp xóa PUT");
        var noteId = await SeedNoteAsync(user.Id, "Ghi chú", "Ban đầu", itemId: null, rowVersion: 0, updatedAt: BaseTime);

        // POST chờ khóa xóa mục xong -> trả 400.
        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var trash = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", lockConn, tx))
            {
                trash.Parameters.AddWithValue("id", itemForPost);
                Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
            }

            var postTask = PostNoteAsync(token, "Tạo mới", "Nội dung", itemForPost);
            var observedLockWait = await WaitForLockAsync(database.ApiConnectionString, "items", Ct);
            await tx.CommitAsync(Ct);
            Assert.True(observedLockWait, "POST /api/notes phải chờ khóa dòng items.");

            using var res = await postTask;
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("itemId", out _));
        }

        // PUT chờ khóa xóa mục xong -> vẫn lưu nội dung với itemId = null.
        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var trash = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", lockConn, tx))
            {
                trash.Parameters.AddWithValue("id", itemForPut);
                Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
            }

            var putTask = PutNoteAsync(token, noteId, "Đã sửa", "Nội dung mới", itemForPut, version: 0);
            var observedLockWait = await WaitForLockAsync(database.ApiConnectionString, "items", Ct);
            await tx.CommitAsync(Ct);
            Assert.True(observedLockWait, "PUT /api/notes/{id} phải chờ khóa dòng items.");

            using var res = await putTask;
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        await using var db = database.CreateContext();
        Assert.False(await db.Notes.AsNoTracking().AnyAsync(n => n.ItemId == itemForPost, Ct));
        var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
        Assert.Null(stored.ItemId);
        Assert.Equal("Nội dung mới", stored.ContentMd);
    }

    [Fact]
    public async Task TC165_Tao_va_tu_luu_ghi_chu_giu_FOR_SHARE_truoc_khi_xoa_muc_tat_dinh()
    {
        // Đổi bỏ FOR SHARE trên items thì lệnh xóa mục không bị chặn và ghi chú sống bị trỏ vào mục đã xóa.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemForPost = await SeedItemAsync(user.Id, "Mục giữ khóa POST");
        var itemForPut = await SeedItemAsync(user.Id, "Mục giữ khóa PUT");
        var existingNoteId = await SeedNoteAsync(user.Id, "Ghi chú", "Ban đầu", itemId: null, rowVersion: 0, updatedAt: BaseTime);

        var gate = new PauseAfterForShareInterceptor();
        await using var customApi = CreateCustomHost(gate);

        // Thứ tự 2 cho POST: POST khóa FOR SHARE trước -> xóa mục phải chờ -> thả POST -> xóa mục gỡ liên kết.
        using (var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            gate.Arm();
            var postTask = client.PostAsJsonAsync("/api/notes", new { title = "Gắn mục", contentMd = "Nội dung", itemId = itemForPost }, Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var deleteTask = DeleteItemAndUnlinkNotesAsync(itemForPost);
            var observedLockWait = await WaitForLockAsync(database.ApiConnectionString, "items", Ct);
            Assert.True(observedLockWait, "Xóa mục phải chờ khóa FOR SHARE của POST /api/notes.");
            gate.Release();

            using (var postRes = await postTask)
            {
                Assert.Equal(HttpStatusCode.Created, postRes.StatusCode);
            }

            Assert.Equal(1, await deleteTask);
        }

        // Thứ tự 2 cho PUT: PUT khóa FOR SHARE trước -> xóa mục phải chờ -> thả PUT -> xóa mục gỡ liên kết.
        using (var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            gate.Arm();
            var putTask = client.PutAsJsonAsync($"/api/notes/{existingNoteId}", new
            {
                title = "Ghi chú",
                contentMd = "Đã gắn mục",
                itemId = itemForPut,
                version = 0,
                overwrite = false,
            }, Ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var deleteTask = DeleteItemAndUnlinkNotesAsync(itemForPut);
            var observedLockWait = await WaitForLockAsync(database.ApiConnectionString, "items", Ct);
            Assert.True(observedLockWait, "Xóa mục phải chờ khóa FOR SHARE của PUT /api/notes/{id}.");
            gate.Release();

            using (var putRes = await putTask)
            {
                Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);
            }

            Assert.Equal(1, await deleteTask);
        }

        await using var db = database.CreateContext();
        Assert.False(await db.Notes.AsNoTracking().AnyAsync(n => n.ItemId == itemForPost, Ct));
        Assert.False(await db.Notes.AsNoTracking().AnyAsync(n => n.ItemId == itemForPut, Ct));
        var updated = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == existingNoteId, Ct);
        Assert.Equal("Đã gắn mục", updated.ContentMd);
        Assert.Null(updated.ItemId);
        Assert.Equal(itemForPut, updated.PrevItemId);
    }

    [Fact]
    public async Task TC172_Gioi_han_200KB_UTF8_va_body_ky_tu_thoat_2MB()
    {
        // Đổi đếm ký tự thay vì byte UTF-8 hoặc không nâng giới hạn body lên 2 MB thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var title50 = new string('á', 50); // 100 byte UTF-8
        var contentExact = new string('a', 204_700); // tổng = 204.800 byte
        var contentOver = new string('a', 204_701); // tổng = 204.801 byte

        Guid noteId;
        using (var okCreate = await PostNoteAsync(token, title50, contentExact, itemId: null))
        {
            Assert.Equal(HttpStatusCode.Created, okCreate.StatusCode);
            noteId = (await okCreate.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var overCreate = await PostNoteAsync(token, title50, contentOver, itemId: null))
        {
            var body = await ProblemAssert.IsAsync(overCreate, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        using (var okPut = await PutNoteAsync(token, noteId, title50, contentExact, itemId: null, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, okPut.StatusCode);
        }

        using (var overPut = await PutNoteAsync(token, noteId, title50, contentOver, itemId: null, version: 0))
        {
            var body = await ProblemAssert.IsAsync(overPut, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        // Body JSON toàn ký tự thoát (\u0022 * 204.800 ≈ 1,23 MB < 2 MB, nội dung thật đúng 204.800 byte).
        var escaped200Kb = string.Concat(Enumerable.Repeat("\\u0022", 204_800));
        var escapedCreateJson = $"{{\"title\":null,\"contentMd\":\"{escaped200Kb}\",\"itemId\":null}}";
        Guid escapedNoteId;
        using (var escapedCreateRes = await SendRawJsonAsync(HttpMethod.Post, "/api/notes", token, escapedCreateJson))
        {
            Assert.Equal(HttpStatusCode.Created, escapedCreateRes.StatusCode);
            escapedNoteId = (await escapedCreateRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        var escapedPutJson = $"{{\"title\":null,\"contentMd\":\"{escaped200Kb}\",\"itemId\":null,\"version\":0,\"overwrite\":false}}";
        using (var escapedPutRes = await SendRawJsonAsync(HttpMethod.Put, $"/api/notes/{escapedNoteId}", token, escapedPutJson))
        {
            Assert.Equal(HttpStatusCode.OK, escapedPutRes.StatusCode);
        }

        // Body JSON vượt 2 MB phải trả 413 payload_too_large.
        var over2MbJson = "{\"title\":null,\"contentMd\":\"" + new string('x', (2 * 1024 * 1024) + 1) + "\"}";
        using (var overBodyCreate = await SendRawJsonAsync(HttpMethod.Post, "/api/notes", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(overBodyCreate, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        using (var overBodyPut = await SendRawJsonAsync(HttpMethod.Put, $"/api/notes/{noteId}", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(overBodyPut, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        await using var db = database.CreateContext();
        Assert.Equal(2, await db.Notes.AsNoTracking().CountAsync(n => n.UserId == user.Id, Ct));
        Assert.Equal(0, (await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct)).RowVersion);
    }

    [Fact]
    public async Task TC175a_b_c_d_Tu_luu_khi_muc_da_xoa_cua_nguoi_khac_hoac_ghi_chu_da_xoa()
    {
        // Đổi luôn xóa trắng 3 cột dấu vết khi item_id vẫn null, hoặc trả 400 thay vì bỏ liên kết, thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var itemA = await SeedItemAsync(userA.Id, "Mục A");
        var itemB = await SeedItemAsync(userB.Id, "Mục B");
        var missingItem = Guid.CreateVersion7();

        // (a) Xóa M, gỡ liên kết có điền 3 cột dấu vết; tự lưu N kèm itemId = M.
        var batchId = Guid.CreateVersion7();
        var noteId = await SeedNoteAsync(userA.Id, "N", "Cũ", itemA, rowVersion: 1, updatedAt: BaseTime);
        await using (var db = database.CreateContext())
        {
            await db.Items.Where(i => i.Id == itemA).ExecuteUpdateAsync(s => s.SetProperty(i => i.DeletedAt, BaseTime), Ct);
            await db.Notes.Where(n => n.Id == noteId).ExecuteUpdateAsync(s => s
                .SetProperty(n => n.ItemId, (Guid?)null)
                .SetProperty(n => n.UnlinkedBatchId, batchId)
                .SetProperty(n => n.PrevItemId, itemA)
                .SetProperty(n => n.UnlinkedAt, BaseTime), Ct);
        }

        using (var resA = await PutNoteAsync(tokenA, noteId, "N", "Mới (a)", itemA, version: 1))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var body = await resA.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Equal("Mới (a)", stored.ContentMd);
            Assert.Null(stored.ItemId);
            Assert.Equal(batchId, stored.UnlinkedBatchId);
            Assert.Equal(itemA, stored.PrevItemId);
            Assert.Equal(BaseTime, stored.UnlinkedAt);
        }

        // (b) Ghi chú bị xóa, mục bị xóa, khôi phục ghi chú -> tự lưu kèm mục đã xóa -> 200, bỏ liên kết (cả đổi lẫn giữ nguyên nội dung).
        var noteB = await SeedNoteAsync(userA.Id, "NB", "Cũ", itemId: itemA, rowVersion: 0, updatedAt: BaseTime);
        using (var resB = await PutNoteAsync(tokenA, noteB, "NB", "Mới (b)", itemA, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, resB.StatusCode);
            var body = await resB.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteB, Ct);
            Assert.Null(stored.ItemId);
            Assert.Equal(1, stored.RowVersion);
            Assert.Equal("Mới (b)", stored.ContentMd);
        }

        var noteBSame = await SeedNoteAsync(userA.Id, "NB giữ nguyên", "Giữ nguyên", itemId: itemA, rowVersion: 0, updatedAt: BaseTime);
        using (var resBSame = await PutNoteAsync(tokenA, noteBSame, "NB giữ nguyên", "Giữ nguyên", itemA, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, resBSame.StatusCode);
            var body = await resBSame.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteBSame, Ct);
            Assert.Null(stored.ItemId);
            Assert.Equal(1, stored.RowVersion);
            Assert.Equal("Giữ nguyên", stored.ContentMd);
        }

        // (c) Tự lưu với itemId của B trả về giống hệt itemId không tồn tại.
        JsonElement bodyOther;
        JsonElement bodyMissing;
        using (var resOther = await PutNoteAsync(tokenA, noteB, "NB", "Mới (c)", itemB, version: 1))
        {
            Assert.Equal(HttpStatusCode.OK, resOther.StatusCode);
            bodyOther = await resOther.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, bodyOther.GetProperty("itemId").ValueKind);
        }

        using (var resMissing = await PutNoteAsync(tokenA, noteB, "NB", "Mới (c2)", missingItem, version: 2))
        {
            Assert.Equal(HttpStatusCode.OK, resMissing.StatusCode);
            bodyMissing = await resMissing.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, bodyMissing.GetProperty("itemId").ValueKind);
        }

        Assert.Equal(bodyOther.EnumerateObject().Select(p => p.Name), bodyMissing.EnumerateObject().Select(p => p.Name));

        // (d) Ghi chú đã ở thùng rác -> tự lưu trả 404.
        var trashedNote = await SeedNoteAsync(userA.Id, "Đã xóa", "Cũ", itemId: null, rowVersion: 0, updatedAt: BaseTime, deletedAt: BaseTime);
        using (var resD = await PutNoteAsync(tokenA, trashedNote, "Đã xóa", "Mới", itemId: null, version: 0))
        {
            await ProblemAssert.IsAsync(resD, HttpStatusCode.NotFound, "not_found");
        }
    }

    [Fact]
    public async Task TC177_Ky_tu_NUL_trong_tieu_de_va_noi_dung()
    {
        // Đổi bỏ lọc \0 ở tiêu đề hoặc cho lọt \0 ở contentMd xuống Postgres (500) thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        Guid noteId;
        using (var created = await PostNoteAsync(token, "  Ghi\0 chú  ", "Nội dung sạch", itemId: null))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            noteId = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal("Ghi chú", (await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct)).Title);
        }

        using (var onlyNulTitle = await PutNoteAsync(token, noteId, " \0 ", "Nội dung sạch", itemId: null, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, onlyNulTitle.StatusCode);
            var body = await onlyNulTitle.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("title").ValueKind);
        }

        using (var nulPost = await PostNoteAsync(token, "OK", "Có \0 ở đây", itemId: null))
        {
            var body = await ProblemAssert.IsAsync(nulPost, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("contentMd", out _));
        }

        using (var nulPut = await PutNoteAsync(token, noteId, null, "Có \0 ở đây", itemId: null, version: 1))
        {
            var body = await ProblemAssert.IsAsync(nulPut, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("contentMd", out _));
        }
    }

    [Fact]
    public async Task TC98_Ghi_chu_cua_nguoi_khac_tra_404_giong_nhau_va_tao_voi_muc_nguoi_khac_tra_400()
    {
        // Đổi bỏ lọc user_id hoặc lộ thông điệp khác nhau giữa người khác, thùng rác và không tồn tại thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingNote = Guid.CreateVersion7();
        var trashedNote = await SeedNoteAsync(userA.Id, "Thùng rác", "nd", null, 0, BaseTime, deletedAt: BaseTime);
        var otherNote = await SeedNoteAsync(userB.Id, "Của B", "nd", null, 0, BaseTime);

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await GetNoteAsync(tokenA, missingNote), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await GetNoteAsync(tokenA, trashedNote), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await GetNoteAsync(tokenA, otherNote), HttpStatusCode.NotFound, "not_found"));

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await PutNoteAsync(tokenA, missingNote, "x", "y", null, 0), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await PutNoteAsync(tokenA, trashedNote, "x", "y", null, 0), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await PutNoteAsync(tokenA, otherNote, "x", "y", null, 0), HttpStatusCode.NotFound, "not_found"));

        AssertSameProblemExceptTraceId(
            await ProblemAssert.IsAsync(await DeleteNoteAsync(tokenA, missingNote), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await DeleteNoteAsync(tokenA, trashedNote), HttpStatusCode.NotFound, "not_found"),
            await ProblemAssert.IsAsync(await DeleteNoteAsync(tokenA, otherNote), HttpStatusCode.NotFound, "not_found"));

        using (var enRes = await GetNoteAsync(tokenA, otherNote, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(enRes, HttpStatusCode.NotFound, "not_found");
            Assert.Equal("Not found", body.GetProperty("title").GetString());
        }

        // POST với mục không tồn tại, mục đã xóa, mục của B đều trả 400 giống hệt nhau.
        var missingItem = Guid.CreateVersion7();
        var trashedItem = await SeedItemAsync(userA.Id, "Mục đã xóa", deletedAt: BaseTime);
        var otherItem = await SeedItemAsync(userB.Id, "Mục của B");

        var pMissing = await ProblemAssert.IsAsync(await PostNoteAsync(tokenA, "A", "B", missingItem), HttpStatusCode.BadRequest, "validation_failed");
        var pTrashed = await ProblemAssert.IsAsync(await PostNoteAsync(tokenA, "A", "B", trashedItem), HttpStatusCode.BadRequest, "validation_failed");
        var pOther = await ProblemAssert.IsAsync(await PostNoteAsync(tokenA, "A", "B", otherItem), HttpStatusCode.BadRequest, "validation_failed");
        AssertSameProblemExceptTraceId(pMissing, pTrashed, pOther);
        Assert.Equal(
            pMissing.GetProperty("errors").GetProperty("itemId")[0].GetString(),
            pOther.GetProperty("errors").GetProperty("itemId")[0].GetString());
    }

    [Fact]
    public async Task TC65_Ghi_chu_trong_thung_rac_khong_hien_o_API_nao()
    {
        // Đổi bỏ lọc deleted_at IS NULL ở bất kỳ API nào thì ghi chú đã xóa lọt ra ngoài và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Mục học");
        var noteId = await SeedNoteAsync(user.Id, "Docker bí mật", "Docker nội dung", itemId, 0, BaseTime, deletedAt: BaseTime);

        using var get = await GetNoteAsync(token, noteId);
        await ProblemAssert.IsAsync(get, HttpStatusCode.NotFound, "not_found");

        using var put = await PutNoteAsync(token, noteId, "Sửa", "Sửa", itemId, 0);
        await ProblemAssert.IsAsync(put, HttpStatusCode.NotFound, "not_found");

        using var del = await DeleteNoteAsync(token, noteId);
        await ProblemAssert.IsAsync(del, HttpStatusCode.NotFound, "not_found");

        using (var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            var list = await (await client.GetAsync("/api/notes", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(0, list.GetProperty("items").GetArrayLength());

            var search = await (await client.GetAsync("/api/notes?q=docker", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(0, search.GetProperty("items").GetArrayLength());

            var itemDetail = await (await client.GetAsync($"/api/items/{itemId}", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(0, itemDetail.GetProperty("notes").GetArrayLength());
        }
    }

    [Fact]
    public async Task Ghi_de_co_chu_y_ghi_dung_mot_dong_nhat_ky_khong_noi_dung_va_gui_lai_khong_them()
    {
        // Đổi không ghi nhật ký khi overwrite=true, ghi nội dung vào nhật ký, hoặc ghi trùng khi gửi lại thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var secretTitle = "Tiêu đề mật không log";
        var secretContent = "Nội dung mật không được vào activity_logs";
        var noteId = await SeedNoteAsync(user.Id, "Bản 0", "ND 0", itemId: null, rowVersion: 0, updatedAt: BaseTime);

        using (var first = await PutNoteAsync(token, noteId, "Bản 1", "ND 1", null, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var overwrite = await PutNoteAsync(token, noteId, secretTitle, secretContent, null, version: 1, overwrite: true))
        {
            Assert.Equal(HttpStatusCode.OK, overwrite.StatusCode);
            var body = await overwrite.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        // Gửi lại lần nữa đúng nội dung đó kèm overwrite: true -> vẫn đúng 1 dòng nhật ký.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var retry = await PutNoteAsync(token, noteId, secretTitle, secretContent, null, version: 1, overwrite: true))
        {
            Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
            var body = await retry.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(2, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var logs = await db.ActivityLogs.AsNoTracking().Where(l => l.EntityId == noteId).ToListAsync(Ct);
            Assert.Single(logs);
            Assert.Equal(ActivityEntityType.Note, logs[0].EntityType);
            Assert.Equal(ActivityAction.Overwritten, logs[0].Action);
            Assert.DoesNotContain(secretTitle, logs[0].Before ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain(secretTitle, logs[0].After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain(secretContent, logs[0].After ?? "", StringComparison.Ordinal);
        }

        // Ghi activity_logs lỗi phải rollback cả cập nhật ghi đè và xóa mềm.
        var failLog = new FailActivityLogInsertInterceptor();
        await using var failingApi = CreateCustomHost(failLog);
        using (var client = failingApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            failLog.Reset();
            using var owFail = await client.PutAsJsonAsync($"/api/notes/{noteId}", new
            {
                title = "Không lưu",
                contentMd = "Không lưu",
                itemId = (Guid?)null,
                version = 2,
                overwrite = true,
            }, Ct);
            await ProblemAssert.IsAsync(owFail, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(failLog.Triggered);

            failLog.Reset();
            using var delFail = await client.DeleteAsync($"/api/notes/{noteId}", Ct);
            await ProblemAssert.IsAsync(delFail, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(failLog.Triggered);
        }

        await using (var db = database.CreateContext())
        {
            var still = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Equal(2, still.RowVersion);
            Assert.Equal(secretTitle, still.Title);
            Assert.Null(still.DeletedAt);
        }
    }

    [Fact]
    public async Task Doi_itemId_sang_muc_khac_xoa_trang_ba_cot_dau_vet()
    {
        // Đổi không xóa trắng unlinked_batch_id, prev_item_id, unlinked_at khi item_id đổi so với DB thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var prevItem = await SeedItemAsync(user.Id, "Mục cũ", deletedAt: BaseTime);
        var newItem = await SeedItemAsync(user.Id, "Mục mới");
        var noteId = await SeedNoteAsync(user.Id, "Ghi chú", "ND", itemId: null, rowVersion: 0, updatedAt: BaseTime);

        await using (var db = database.CreateContext())
        {
            await db.Notes.Where(n => n.Id == noteId).ExecuteUpdateAsync(s => s
                .SetProperty(n => n.UnlinkedBatchId, Guid.CreateVersion7())
                .SetProperty(n => n.PrevItemId, prevItem)
                .SetProperty(n => n.UnlinkedAt, BaseTime), Ct);
        }

        using (var res = await PutNoteAsync(token, noteId, "Ghi chú", "ND", newItem, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(newItem, body.GetProperty("itemId").GetGuid());
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Equal(newItem, stored.ItemId);
            Assert.Null(stored.UnlinkedBatchId);
            Assert.Null(stored.PrevItemId);
            Assert.Null(stored.UnlinkedAt);
        }
    }

    [Fact]
    public async Task TC65b_Ghi_chu_moi_trung_ten_ghi_chu_trong_thung_rac_va_dang_co_van_tao_duoc()
    {
        // Thêm ràng buộc tên ghi chú không trùng thì lần tạo thứ hai đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var trashed = await SeedNoteAsync(user.Id, "Docker", "cũ", itemId: null, rowVersion: 0, updatedAt: BaseTime);
        using (var deleted = await DeleteNoteAsync(token, trashed))
        {
            Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
        }

        for (var i = 0; i < 2; i++)
        {
            using var created = await PostNoteAsync(token, "Docker", "mới", itemId: null);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }
    }

    [Fact]
    public async Task TC61_Xoa_ghi_chu_giu_nguyen_updated_at_version_xoa_dau_vet_va_xoa_lai_tra_404()
    {
        // Đổi updated_at/row_version khi xóa, không xóa dấu vết gỡ liên kết, hoặc xóa lại không trả 404 thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var prevItem = await SeedItemAsync(user.Id, "Mục cũ", deletedAt: BaseTime);
        var noteId = await SeedNoteAsync(user.Id, "Tên mật", "Nội dung mật", itemId: null, rowVersion: 5, updatedAt: BaseTime);

        await using (var db = database.CreateContext())
        {
            await db.Notes.Where(n => n.Id == noteId).ExecuteUpdateAsync(s => s
                .SetProperty(n => n.UnlinkedBatchId, Guid.CreateVersion7())
                .SetProperty(n => n.PrevItemId, prevItem)
                .SetProperty(n => n.UnlinkedAt, BaseTime), Ct);
        }

        // Nhảy 4 phút (< TTL 5 phút của access token) để kiểm tra undoExpiresAt = now + 10 giây.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        Guid batchId;
        using (var res = await DeleteNoteAsync(token, noteId))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(BaseTime.AddMinutes(4).AddSeconds(10), body.GetProperty("undoExpiresAt").GetDateTimeOffset());
        }

        using (var again = await DeleteNoteAsync(token, noteId))
        {
            await ProblemAssert.IsAsync(again, HttpStatusCode.NotFound, "not_found");
        }

        await using (var db = database.CreateContext())
        {
            var stored = await db.Notes.IgnoreQueryFilters().AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Equal(BaseTime.AddMinutes(4), stored.DeletedAt);
            Assert.Equal(batchId, stored.DeletedBatchId);
            Assert.Equal(BaseTime, stored.UpdatedAt);
            Assert.Equal(5, stored.RowVersion);
            Assert.Null(stored.UnlinkedBatchId);
            Assert.Null(stored.PrevItemId);
            Assert.Null(stored.UnlinkedAt);

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == noteId, Ct);
            Assert.Equal(ActivityEntityType.Note, log.EntityType);
            Assert.Equal(ActivityAction.Deleted, log.Action);
            Assert.DoesNotContain("Tên mật", log.After ?? "", StringComparison.Ordinal);
            Assert.DoesNotContain("Nội dung mật", log.After ?? "", StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task Thieu_Bearer_o_ca_6_API_tra_401()
    {
        // Đổi bỏ RequireAuthorization ở bất kỳ API nào trong 6 API thì đỏ.
        var id = Guid.CreateVersion7();
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());

        await ProblemAssert.IsAsync(await client.GetAsync("/api/notes", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.PostAsJsonAsync("/api/notes", new { contentMd = "" }, Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.GetAsync($"/api/notes/{id}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.PutAsJsonAsync($"/api/notes/{id}", new { contentMd = "", version = 0 }, Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.DeleteAsync($"/api/notes/{id}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await client.GetAsync($"/api/items/{id}", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    [Fact]
    public async Task Bien_tieu_de_200_rong_luu_null_va_201_tra_400()
    {
        // Đổi ngưỡng 200 hoặc không đổi chuỗi rỗng/khoảng trắng thành null thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var len200 = new string('a', 200);
        var len201 = new string('a', 201);

        Guid idEmpty;
        using (var rEmpty = await PostNoteAsync(token, "", "nd", null))
        {
            Assert.Equal(HttpStatusCode.Created, rEmpty.StatusCode);
            idEmpty = (await rEmpty.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        Guid id200;
        using (var r200 = await PostNoteAsync(token, len200, "nd", null))
        {
            Assert.Equal(HttpStatusCode.Created, r200.StatusCode);
            id200 = (await r200.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        using (var r201Post = await PostNoteAsync(token, len201, "nd", null))
        {
            var body = await ProblemAssert.IsAsync(r201Post, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
        }

        using (var r201Put = await PutNoteAsync(token, id200, len201, "nd", null, version: 0))
        {
            var body = await ProblemAssert.IsAsync(r201Put, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("title", out _));
        }

        using (var rBlankPut = await PutNoteAsync(token, id200, "   ", "nd", null, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, rBlankPut.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await rBlankPut.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("title").ValueKind);
        }

        await using var db = database.CreateContext();
        Assert.Null((await db.Notes.AsNoTracking().SingleAsync(n => n.Id == idEmpty, Ct)).Title);
        Assert.Null((await db.Notes.AsNoTracking().SingleAsync(n => n.Id == id200, Ct)).Title);
    }

    [Theory]
    [InlineData("{\"title\":null,\"contentMd\":\"\"}")]
    [InlineData("{\"title\":null,\"contentMd\":\"\",\"version\":null}")]
    [InlineData("{\"title\":null,\"contentMd\":\"\",\"version\":-1}")]
    [InlineData("{\"title\":null,\"version\":0}")]
    [InlineData("{\"title\":null,\"contentMd\":null,\"version\":0}")]
    [InlineData("null")]
    [InlineData("{")]
    [InlineData("")]
    public async Task Bien_version_thieu_am_va_body_sai_tra_400(string rawJson)
    {
        // Đổi ngầm hiểu version thiếu là 0, nhận version âm, hoặc nhận contentMd null ở PUT thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "Gốc", "ND", null, 0, BaseTime);

        using var res = await SendRawJsonAsync(HttpMethod.Put, $"/api/notes/{noteId}", token, rawJson);
        await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
    }

    [Fact]
    public async Task TC172_Body_chunked_khong_ContentLength_vuot_2MB_va_nhanh_catch_413_tra_limitBytes()
    {
        // Đổi bỏ kiểm totalRead > maxBodyBytes hoặc bỏ catch BadHttpRequestException(413) thì thiếu limitBytes và đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "Gốc", "ND", null, 0, BaseTime);

        // Đệm khoảng trắng để JSON hợp lệ và nội dung thật chỉ 1 byte (< 200 KB), chắc chắn chạm nhánh totalRead > maxBodyBytes.
        var over2MbJson = new string(' ', (2 * 1024 * 1024) + 1) + "{\"title\":null,\"contentMd\":\"a\",\"version\":0}";
        using (var postChunked = await SendChunkedJsonAsync(HttpMethod.Post, "/api/notes", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(postChunked, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        using (var putChunked = await SendChunkedJsonAsync(HttpMethod.Put, $"/api/notes/{noteId}", token, over2MbJson))
        {
            var body = await ProblemAssert.IsAsync(putChunked, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, body.GetProperty("limitBytes").GetInt32());
        }

        // TestServer không tự ném 413 khi đọc luồng như Kestrel, nên giả lập luồng ném đúng ngoại lệ để phủ nhánh catch.
        var streamThrowCount = 0;
        await using var throwingHost = CreateThrowingBodyHost(() => Interlocked.Increment(ref streamThrowCount));
        using (var client = throwingHost.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var postReq = new HttpRequestMessage(HttpMethod.Post, "/api/notes")
            {
                Content = new ChunkedUtf8JsonContent("{\"contentMd\":\"abc\"}"),
            };
            using var postRes = await client.SendAsync(postReq, Ct);
            var postBody = await ProblemAssert.IsAsync(postRes, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, postBody.GetProperty("limitBytes").GetInt32());

            using var putReq = new HttpRequestMessage(HttpMethod.Put, $"/api/notes/{noteId}")
            {
                Content = new ChunkedUtf8JsonContent("{\"contentMd\":\"abc\",\"version\":0}"),
            };
            using var putRes = await client.SendAsync(putReq, Ct);
            var putBody = await ProblemAssert.IsAsync(putRes, HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Equal(204_800, putBody.GetProperty("limitBytes").GetInt32());
        }

        Assert.Equal(2, streamThrowCount);
    }

    [Fact]
    public async Task Muc_thuoc_tuan_hoac_lo_trinh_da_xoa_tra_400_bo_lien_ket_va_an_itemTitle()
    {
        // Đổi bỏ kiểm deleted_at của tuần/lộ trình cha trong ItemReferenceLookup thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var inTrashedWeek = await SeedItemAsync(user.Id, "Mục tuần đã xóa", weekDeletedAt: BaseTime);
        var inTrashedRoadmap = await SeedItemAsync(user.Id, "Mục lộ trình đã xóa", roadmapDeletedAt: BaseTime);

        foreach (var itemId in new[] { inTrashedWeek, inTrashedRoadmap })
        {
            using (var postRes = await PostNoteAsync(token, "Tạo mới", "ND", itemId))
            {
                var body = await ProblemAssert.IsAsync(postRes, HttpStatusCode.BadRequest, "validation_failed");
                Assert.True(body.GetProperty("errors").TryGetProperty("itemId", out _));
            }

            var noteId = await SeedNoteAsync(user.Id, "Gắn mục cha đã xóa", "ND cũ", itemId, rowVersion: 0, updatedAt: BaseTime);

            using (var getRes = await GetNoteAsync(token, noteId))
            {
                Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
                var body = await getRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(JsonValueKind.Null, body.GetProperty("itemTitle").ValueKind);
            }

            using (var putRes = await PutNoteAsync(token, noteId, "Gắn mục cha đã xóa", "ND mới", itemId, version: 0))
            {
                Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);
                var body = await putRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(JsonValueKind.Null, body.GetProperty("itemId").ValueKind);
                Assert.Equal(1, body.GetProperty("version").GetInt32());
            }

            await using var db = database.CreateContext();
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteId, Ct);
            Assert.Null(stored.ItemId);
            Assert.Equal(1, stored.RowVersion);
        }
    }

    [Fact]
    public void StripInlineMarkdown_tuyen_tinh_voi_nhieu_dau_ngoac_khong_dong_va_giu_ket_qua_cu()
    {
        // Đổi bỏ con trỏ đóng đơn điệu khiến quét lại từ đầu thì scanSteps vượt ngưỡng tuyến tính và đỏ.
        Assert.Equal("tài liệu", NotePolicy.StripInlineMarkdown("[tài liệu](https://example.com)"));
        Assert.Equal("ảnh", NotePolicy.StripInlineMarkdown("![ảnh](https://example.com/a.png)"));
        Assert.Equal("đậm gạch chân code", NotePolicy.StripInlineMarkdown("**đậm** ~~gạch~~ __chân__ `code`"));
        Assert.Equal("[[[a] link img [[", NotePolicy.StripInlineMarkdown("[[[a] [link](https://x.test) ![img](https://y.test) [["));

        string[] worstCases =
        [
            new string('[', 10_000),
            new string('[', 10_000) + "]",
            new string('[', 10_000) + "](" + new string('a', 10_000),
            string.Concat(Enumerable.Repeat("![", 5_000)),
        ];

        foreach (var input in worstCases)
        {
            var output = NotePolicy.StripInlineMarkdown(input, out var scanSteps);
            Assert.Equal(input, output);
            Assert.True(scanSteps <= input.Length * 4L, $"Kỳ vọng tuyến tính (<= {input.Length * 4L}), thực tế {scanSteps} bước với n={input.Length}.");
        }

        Assert.Equal(new string('[', 200), NotePolicy.BuildDisplayTitle(null, new string('[', 180 * 1024)));
    }

    [Fact]
    public async Task TC164_Xung_dot_version_khong_chay_UPDATE_va_khong_SELECT_lai_notes()
    {
        // Đổi bỏ kiểm phiên bản lệch từ dòng vừa khóa FOR NO KEY UPDATE thì phát sinh UPDATE/SELECT thừa và đỏ.
        var spy = new NotesSqlSpyInterceptor();
        await using var customApi = CreateCustomHost(spy);

        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Mục liên kết");
        var noteId = await SeedNoteAsync(user.Id, "Tiêu đề 7", "Nội dung 7", itemId, rowVersion: 7, updatedAt: BaseTime);

        using var client = customApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        spy.Reset();

        using var conflict = await client.PutAsJsonAsync($"/api/notes/{noteId}", new
        {
            title = "Tiêu đề khác",
            contentMd = "Nội dung khác",
            itemId,
            version = 6,
            overwrite = false,
        }, Ct);

        var body = await ProblemAssert.IsAsync(conflict, HttpStatusCode.Conflict, "version_conflict");
        Assert.Equal(7, body.GetProperty("currentVersion").GetInt32());
        var server = body.GetProperty("server");
        Assert.Equal("Tiêu đề 7", server.GetProperty("title").GetString());
        Assert.Equal("Nội dung 7", server.GetProperty("contentMd").GetString());
        Assert.Equal(itemId, server.GetProperty("itemId").GetGuid());
        Assert.Equal("Mục liên kết", server.GetProperty("itemTitle").GetString());
        Assert.Equal(7, server.GetProperty("version").GetInt32());
        Assert.Equal(BaseTime, server.GetProperty("updatedAt").GetDateTimeOffset());

        Assert.Equal(0, spy.UpdateNotesCount);
        Assert.Equal(1, spy.SelectNotesCount);
    }

    [Fact]
    public async Task POST_rong_contentMd_null_tra_201_va_JSON_hong_itemId_sai_dang_tra_400()
    {
        // Đổi từ chối contentMd thiếu/null ở POST hoặc chấp nhận JSON hỏng/itemId sai dạng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        foreach (var validEmptyJson in new[] { "{}", "{\"contentMd\":null}" })
        {
            using var res = await SendRawJsonAsync(HttpMethod.Post, "/api/notes", token, validEmptyJson);
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var id = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();

            await using var db = database.CreateContext();
            var stored = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == id, Ct);
            Assert.Null(stored.Title);
            Assert.Equal("", stored.ContentMd);
            Assert.Null(stored.ItemId);
            Assert.Equal(0, stored.RowVersion);
        }

        foreach (var badJson in new[] { "{", "", "null", "{\"itemId\":\"khong-phai-uuid\"}" })
        {
            using var res = await SendRawJsonAsync(HttpMethod.Post, "/api/notes", token, badJson);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    [Fact]
    public async Task GET_ghi_chu_co_gan_muc_tra_du_8_truong()
    {
        // Đổi thiếu hoặc sai bất kỳ trường nào trong 8 trường chi tiết ghi chú có gắn mục thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var itemId = await SeedItemAsync(user.Id, "Quan hệ một-nhiều");

        Guid noteId;
        using (var createRes = await PostNoteAsync(token, "Ghi chú EF", "# Ban đầu", itemId))
        {
            Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
            noteId = (await createRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        using (var putRes = await PutNoteAsync(token, noteId, "Ghi chú EF", "# Đã cập nhật", itemId, version: 0))
        {
            Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);
        }

        using var getRes = await GetNoteAsync(token, noteId);
        Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
        var body = await getRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(8, body.EnumerateObject().Count());
        Assert.Equal(noteId, body.GetProperty("id").GetGuid());
        Assert.Equal("Ghi chú EF", body.GetProperty("title").GetString());
        Assert.Equal("# Đã cập nhật", body.GetProperty("contentMd").GetString());
        Assert.Equal(itemId, body.GetProperty("itemId").GetGuid());
        Assert.Equal(1, body.GetProperty("version").GetInt32());
        Assert.Equal(BaseTime, body.GetProperty("createdAt").GetDateTimeOffset());
        Assert.Equal(BaseTime.AddMinutes(3), body.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal("Quan hệ một-nhiều", body.GetProperty("itemTitle").GetString());
    }

    private static void AssertSameProblemExceptTraceId(params JsonElement[] problems)
    {
        var first = problems[0];
        foreach (var p in problems.Skip(1))
        {
            Assert.Equal(first.GetProperty("status").GetInt32(), p.GetProperty("status").GetInt32());
            Assert.Equal(first.GetProperty("code").GetString(), p.GetProperty("code").GetString());
            Assert.Equal(first.GetProperty("title").GetString(), p.GetProperty("title").GetString());
            Assert.Equal(first.GetProperty("detail").GetString(), p.GetProperty("detail").GetString());
        }
    }

    private static async Task<bool> WaitForLockAsync(string connectionString, string tableName, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            await using var cmd = new NpgsqlCommand(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE @pattern)",
                conn);
            cmd.Parameters.AddWithValue("pattern", $"%{tableName}%");
            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    private async Task<int> DeleteItemAndUnlinkNotesAsync(Guid itemId)
    {
        await using var conn = new NpgsqlConnection(database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        await using var tx = await conn.BeginTransactionAsync(Ct);
        await using (var delItem = new NpgsqlCommand("UPDATE items SET deleted_at = now() WHERE id = @id", conn, tx))
        {
            delItem.Parameters.AddWithValue("id", itemId);
            Assert.Equal(1, await delItem.ExecuteNonQueryAsync(Ct));
        }

        int unlinked;
        await using (var unlink = new NpgsqlCommand(
            "UPDATE notes SET item_id = NULL, unlinked_batch_id = @batch, prev_item_id = @id, unlinked_at = now() WHERE item_id = @id AND deleted_at IS NULL",
            conn, tx))
        {
            unlink.Parameters.AddWithValue("batch", Guid.CreateVersion7());
            unlink.Parameters.AddWithValue("id", itemId);
            unlinked = await unlink.ExecuteNonQueryAsync(Ct);
        }

        await tx.CommitAsync(Ct);
        return unlinked;
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "NoteTest/1.0", IPAddress.Parse(TestIpGenerator.NextIpv4()), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostNoteAsync(string token, string? title, string? contentMd, Guid? itemId)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsJsonAsync("/api/notes", new { title, contentMd, itemId }, Ct);
    }

    private async Task<HttpResponseMessage> GetNoteAsync(string token, Guid id, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.GetAsync($"/api/notes/{id}", Ct);
    }

    private async Task<HttpResponseMessage> PutNoteAsync(
        string token, Guid id, string? title, string contentMd, Guid? itemId, int version, bool overwrite = false)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PutAsJsonAsync($"/api/notes/{id}", new { title, contentMd, itemId, version, overwrite }, Ct);
    }

    private async Task<HttpResponseMessage> DeleteNoteAsync(string token, Guid id)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.DeleteAsync($"/api/notes/{id}", Ct);
    }

    private async Task<HttpResponseMessage> SendRawJsonAsync(HttpMethod method, string path, string token, string json)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        using var request = new HttpRequestMessage(method, path)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request, Ct);
    }

    private async Task<HttpResponseMessage> SendChunkedJsonAsync(HttpMethod method, string path, string token, string json)
    {
        using var client = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
        var content = new ChunkedUtf8JsonContent(json);
        Assert.Null(content.Headers.ContentLength);
        using var request = new HttpRequestMessage(method, path) { Content = content };
        request.Headers.TransferEncodingChunked = true;
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request, Ct);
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
        Guid userId, string? title, string contentMd, Guid? itemId, int rowVersion, DateTimeOffset updatedAt, DateTimeOffset? deletedAt = null)
    {
        var note = new Note
        {
            UserId = userId,
            Title = title,
            ContentMd = contentMd,
            ItemId = itemId,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        await using var db = database.CreateContext();
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);
        return note.Id;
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

    public sealed class NoteHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class PauseAfterForShareInterceptor : DbCommandInterceptor
    {
        private int _armed;

        public TaskCompletionSource Entered { get; private set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        private TaskCompletionSource _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Arm()
        {
            Entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Interlocked.Exchange(ref _armed, 1);
        }

        public void Release() => _gate.TrySetResult();

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (IsItemsForShare(command.CommandText) && Interlocked.CompareExchange(ref _armed, 0, 1) == 1)
            {
                Entered.TrySetResult();
                await _gate.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
            }

            return await base.ReaderExecutedAsync(command, eventData, result, cancellationToken);
        }

        private static bool IsItemsForShare(string sql) =>
            sql.Contains("items", StringComparison.OrdinalIgnoreCase)
            && sql.Contains("FOR SHARE", StringComparison.OrdinalIgnoreCase);
    }

    private WebApplicationFactory<Program> CreateThrowingBodyHost(Action onRead) =>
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
                services.AddSingleton<IStartupFilter>(new Throwing413BodyStartupFilter(onRead));
            });
        });

    private sealed class ChunkedUtf8JsonContent : HttpContent
    {
        private readonly byte[] _bytes;

        public ChunkedUtf8JsonContent(string json)
        {
            _bytes = Encoding.UTF8.GetBytes(json);
            Headers.ContentType = new MediaTypeHeaderValue("application/json") { CharSet = "utf-8" };
        }

        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(_bytes, 0, _bytes.Length);

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }

    private sealed class Throwing413BodyStartupFilter(Action onRead) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, rest) =>
            {
                if (context.Request.Path.StartsWithSegments("/api/notes")
                    && (HttpMethods.IsPost(context.Request.Method) || HttpMethods.IsPut(context.Request.Method)))
                {
                    context.Request.ContentLength = null;
                    context.Request.Body = new Throwing413Stream(onRead);
                }

                return rest(context);
            });

            next(app);
        };
    }

    private sealed class Throwing413Stream(Action onRead) : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override void Flush() => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override int Read(byte[] buffer, int offset, int count) => ThrowTooLarge();

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            Task.FromResult(ThrowTooLarge());

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            ValueTask.FromResult(ThrowTooLarge());

        private int ThrowTooLarge()
        {
            onRead();
            throw new BadHttpRequestException("Request body too large.", StatusCodes.Status413PayloadTooLarge);
        }
    }

    private sealed class NotesSqlSpyInterceptor : DbCommandInterceptor
    {
        private int _selectNotesCount;
        private int _updateNotesCount;

        public int SelectNotesCount => Volatile.Read(ref _selectNotesCount);

        public int UpdateNotesCount => Volatile.Read(ref _updateNotesCount);

        public void Reset()
        {
            Interlocked.Exchange(ref _selectNotesCount, 0);
            Interlocked.Exchange(ref _updateNotesCount, 0);
        }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM notes", StringComparison.OrdinalIgnoreCase))
            {
                Interlocked.Increment(ref _selectNotesCount);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("UPDATE notes", StringComparison.OrdinalIgnoreCase))
            {
                Interlocked.Increment(ref _updateNotesCount);
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class FailActivityLogInsertInterceptor : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public void Reset() => Triggered = false;

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            ThrowIfActivityLog(command);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            ThrowIfActivityLog(command);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private void ThrowIfActivityLog(DbCommand command)
        {
            if (command.CommandText.Contains("activity_logs", StringComparison.OrdinalIgnoreCase))
            {
                Triggered = true;
                throw new InvalidOperationException("Lỗi giả lập khi ghi activity_logs");
            }
        }
    }
}
