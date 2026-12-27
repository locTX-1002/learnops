using System.Collections.Concurrent;
using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform.Contracts;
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
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-03, FR-13, FR-14, UC-04, UC-06, BR-19, BR-21, BR-23, BR-27, NFR-02, TC-14, TC-16, TC-18a, TC-18b, TC-98, TC-162, TC-163, TC-202a.
public sealed class RoadmapDeleteTests : IClassFixture<RoadmapDeleteTests.RoadmapDeleteHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly RoadmapDeleteHost host;

    public RoadmapDeleteTests(RoadmapDeleteHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC14_TC163_Xoa_muc_go_lien_ket_danh_so_lai_va_giu_phien_ban_ghi_chu()
    {
        // Đổi thứ tự gỡ liên kết trước khi xóa mục, tăng row_version ghi chú/lỗi hoặc không xóa trắng cột chờ hoàn tác thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "Xóa mục", BaseTime);
        var w1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var w2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");

        var m1 = await SeedItemAsync(
            user.Id, roadmapId, w1, position: 1, "M1 xóa", ItemStatus.Done, rowVersion: 2,
            movedBatchId: Guid.CreateVersion7(), prevWeekId: w2, prevPosition: 1);
        var m2 = await SeedItemAsync(user.Id, roadmapId, w1, position: 2, "M2 sau", ItemStatus.Todo, rowVersion: 4);
        var otherItem = await SeedItemAsync(user.Id, roadmapId, w2, position: 1, "Mục khác", ItemStatus.Done, rowVersion: 0);

        var note1 = await SeedNoteAsync(user.Id, m1, "N1", rowVersion: 3, updatedAt: BaseTime.AddSeconds(-30));
        var note2 = await SeedNoteAsync(user.Id, m1, "N2", rowVersion: 5, updatedAt: BaseTime.AddSeconds(-20));
        var trashedNote = await SeedNoteAsync(user.Id, m1, "N xóa", rowVersion: 1, updatedAt: BaseTime.AddSeconds(-10), deletedAt: BaseTime);
        var noteOther = await SeedNoteAsync(user.Id, otherItem, "N khác", rowVersion: 2, updatedAt: BaseTime.AddSeconds(-5));

        var err1 = await SeedErrorLogAsync(user.Id, m1, "E1", rowVersion: 6, updatedAt: BaseTime.AddSeconds(-40));
        var trashedErr = await SeedErrorLogAsync(user.Id, m1, "E xóa", rowVersion: 1, updatedAt: BaseTime.AddSeconds(-15), deletedAt: BaseTime);

        var tDelete = BaseTime.AddMinutes(1);
        host.Clock.SetUtcNow(tDelete);

        var orderRecorder = new SqlOrderRecorderInterceptor();
        Guid batchId;
        await using (var customApi = CreateCustomHost(orderRecorder))
        using (var client = customApi.CreateBffClient(clientIp: "10.23.1.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.DeleteAsync($"/api/items/{m1}", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(tDelete.AddSeconds(10), body.GetProperty("undoExpiresAt").GetDateTimeOffset());
            Assert.Equal(2, body.GetProperty("unlinkedNotes").GetInt32());
            Assert.Equal(1, body.GetProperty("unlinkedErrorLogs").GetInt32());
            Assert.Equal(0, body.GetProperty("weekPercent").GetInt32());
            Assert.Equal(50, body.GetProperty("roadmapPercent").GetInt32());
        }

        // Phải xóa mềm items trước khi UPDATE notes và error_logs.
        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE notes");
        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE error_logs");

        await using (var db = database.CreateContext())
        {
            var deleted = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == m1, Ct);
            Assert.Equal(tDelete, deleted.DeletedAt);
            Assert.Equal(batchId, deleted.DeletedBatchId);
            Assert.Null(deleted.MovedBatchId);
            Assert.Null(deleted.PrevWeekId);
            Assert.Null(deleted.PrevPosition);

            var kept = await db.Items.AsNoTracking().SingleAsync(i => i.Id == m2, Ct);
            Assert.Equal((1, 4, BaseTime), (kept.Position, kept.RowVersion, kept.UpdatedAt));

            Assert.Equal(tDelete, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).UpdatedAt);

            var n1 = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == note1, Ct);
            var n2 = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == note2, Ct);
            Assert.Equal((null, m1, batchId, tDelete, 3, BaseTime.AddSeconds(-30)), (n1.ItemId, n1.PrevItemId, n1.UnlinkedBatchId, n1.UnlinkedAt, n1.RowVersion, n1.UpdatedAt));
            Assert.Equal((null, m1, batchId, tDelete, 5, BaseTime.AddSeconds(-20)), (n2.ItemId, n2.PrevItemId, n2.UnlinkedBatchId, n2.UnlinkedAt, n2.RowVersion, n2.UpdatedAt));

            var nTrashed = await db.Notes.IgnoreQueryFilters().AsNoTracking().SingleAsync(n => n.Id == trashedNote, Ct);
            Assert.Equal((m1, null, null), (nTrashed.ItemId, nTrashed.PrevItemId, nTrashed.UnlinkedBatchId));

            var nOther = await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteOther, Ct);
            Assert.Equal((otherItem, null), (nOther.ItemId, nOther.UnlinkedBatchId));

            var e1 = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == err1, Ct);
            Assert.Equal((null, m1, batchId, tDelete, 6, BaseTime.AddSeconds(-40)), (e1.ItemId, e1.PrevItemId, e1.UnlinkedBatchId, e1.UnlinkedAt, e1.RowVersion, e1.UpdatedAt));

            var eTrashed = await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking().SingleAsync(e => e.Id == trashedErr, Ct);
            Assert.Equal((m1, null, null), (eTrashed.ItemId, eTrashed.PrevItemId, eTrashed.UnlinkedBatchId));

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == m1, Ct);
            Assert.Equal(ActivityEntityType.Item, log.EntityType);
            Assert.Equal(ActivityAction.Deleted, log.Action);
            Assert.Equal(roadmapId, log.RoadmapId);
            Assert.Equal(tDelete, log.OccurredAt);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal(batchId, afterDoc.RootElement.GetProperty("batchId").GetGuid());
        }

        // Xóa nốt hai mục còn lại -> weekPercent và roadmapPercent về null.
        using (var del2 = await DeleteItemAsync(token, m2))
        {
            Assert.Equal(HttpStatusCode.OK, del2.StatusCode);
            var body = await del2.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("weekPercent").ValueKind);
            Assert.Equal(100, body.GetProperty("roadmapPercent").GetInt32());
        }

        using (var del3 = await DeleteItemAsync(token, otherItem))
        {
            Assert.Equal(HttpStatusCode.OK, del3.StatusCode);
            var body = await del3.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("weekPercent").ValueKind);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("roadmapPercent").ValueKind);
            Assert.Equal(1, body.GetProperty("unlinkedNotes").GetInt32());
        }
    }

    [Fact]
    public async Task TC16_TC18a_TC202a_Xoa_tuan_chuyen_muc_tang_row_version_va_danh_so_lai()
    {
        // Đổi không tăng row_version mục được chuyển, ghi đè lô của mục đã ở thùng rác hoặc thiếu structureVersion trong nhật ký thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var r = await SeedRoadmapAsync(userA.Id, "TC-18a", BaseTime, structureVersion: 5);
        var otherR = await SeedRoadmapAsync(userA.Id, "Khác", BaseTime);
        var otherRWeek = await SeedWeekAsync(userA.Id, otherR, position: 1, name: "Khác W");
        var rB = await SeedRoadmapAsync(userB.Id, "B", BaseTime);
        var weekB = await SeedWeekAsync(userB.Id, rB, position: 1, name: "B W");

        var w1 = await SeedWeekAsync(userA.Id, r, position: 1, name: "Tuần 1", rowVersion: 1);
        var w2 = await SeedWeekAsync(userA.Id, r, position: 2, name: "Tuần 2", rowVersion: 2);
        var w3 = await SeedWeekAsync(userA.Id, r, position: 3, name: "Docker", rowVersion: 4);
        var wTrashed = await SeedWeekAsync(userA.Id, r, position: 4, name: "W xóa", deletedAt: BaseTime);

        var k1 = await SeedItemAsync(userA.Id, r, w1, position: 1, "K1", ItemStatus.Done, rowVersion: 0);
        var m1 = await SeedItemAsync(userA.Id, r, w2, position: 1, "M1", ItemStatus.Todo, rowVersion: 3);
        var m2 = await SeedItemAsync(userA.Id, r, w2, position: 2, "M2", ItemStatus.Done, rowVersion: 5);
        var m3 = await SeedItemAsync(userA.Id, r, w2, position: 3, "M3", ItemStatus.Todo, rowVersion: 1);
        var oldBatch = Guid.CreateVersion7();
        var mOldTrashed = await SeedItemAsync(userA.Id, r, w2, position: 2, "Cũ", ItemStatus.Todo, rowVersion: 7, deletedAt: BaseTime.AddDays(-1), deletedBatchId: oldBatch);

        var noteOnM1 = await SeedNoteAsync(userA.Id, m1, "N trên M1", rowVersion: 2, updatedAt: BaseTime);
        var errOnM1 = await SeedErrorLogAsync(userA.Id, m1, "E trên M1", rowVersion: 4, updatedAt: BaseTime);

        // Kiểm các lỗi 400 trên w2 còn mục.
        foreach (var query in new[]
        {
            "",
            "?itemsAction=move&targetWeekId=" + w1,
            "?itemsAction=move&targetWeekId=" + w1 + "&structureVersion=-1",
            "?itemsAction=move&targetWeekId=" + w1 + "&structureVersion=abc",
            "?itemsAction=unknown&structureVersion=5",
            "?itemsAction=move&targetWeekId=not-a-guid&structureVersion=5",
            "?structureVersion=5",
            "?itemsAction=move&structureVersion=5",
            $"?itemsAction=move&targetWeekId={w2}&structureVersion=5",
        })
        {
            using var res = await DeleteWeekAsync(tokenA, w2, query);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        // Tuần đích sai (khác lộ trình, thùng rác, của B) trả 400 cùng một câu báo.
        string? expectedTargetMsg = null;
        foreach (var badTarget in new[] { otherRWeek, wTrashed, weekB })
        {
            using var res = await DeleteWeekAsync(tokenA, w2, $"?itemsAction=move&targetWeekId={badTarget}&structureVersion=5");
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            var msg = body.GetProperty("errors").GetProperty("targetWeekId")[0].GetString();
            expectedTargetMsg ??= msg;
            Assert.Equal(expectedTargetMsg, msg);
        }

        // Stale structureVersion -> 409 kèm currentVersion = 5.
        using (var stale = await DeleteWeekAsync(tokenA, w2, $"?itemsAction=move&targetWeekId={w1}&structureVersion=4"))
        {
            var body = await ProblemAssert.IsAsync(stale, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(5, body.GetProperty("currentVersion").GetInt32());
        }

        // Xóa tuần 2, chuyển 3 mục sang tuần 1.
        var tDelete = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(tDelete);
        Guid batchId;
        using (var res = await DeleteWeekAsync(tokenA, w2, $"?itemsAction=move&targetWeekId={w1}&structureVersion=5"))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(tDelete.AddSeconds(10), body.GetProperty("undoExpiresAt").GetDateTimeOffset());
            Assert.Equal(0, body.GetProperty("unlinkedNotes").GetInt32());
            Assert.Equal(0, body.GetProperty("unlinkedErrorLogs").GetInt32());
            Assert.Equal(6, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(50, body.GetProperty("roadmapPercent").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(x => x.Id == r, Ct);
            Assert.Equal((6, tDelete), (roadmap.StructureVersion, roadmap.UpdatedAt));

            var liveWeeks = await db.Weeks.AsNoTracking().Where(w => w.RoadmapId == r).OrderBy(w => w.Position).ToListAsync(Ct);
            Assert.Equal(2, liveWeeks.Count);
            Assert.Equal((w1, 1, "Tuần 1", 1, BaseTime), (liveWeeks[0].Id, liveWeeks[0].Position, liveWeeks[0].Name, liveWeeks[0].RowVersion, liveWeeks[0].UpdatedAt));
            Assert.Equal((w3, 2, "Docker", 4, BaseTime), (liveWeeks[1].Id, liveWeeks[1].Position, liveWeeks[1].Name, liveWeeks[1].RowVersion, liveWeeks[1].UpdatedAt));

            var deletedW2 = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == w2, Ct);
            Assert.Equal((tDelete, batchId), (deletedW2.DeletedAt, deletedW2.DeletedBatchId));

            var w1Items = await db.Items.AsNoTracking().Where(i => i.WeekId == w1).OrderBy(i => i.Position).ToListAsync(Ct);
            Assert.Equal([k1, m1, m2, m3], w1Items.Select(i => i.Id).ToArray());
            Assert.Equal([1, 2, 3, 4], w1Items.Select(i => i.Position).ToArray());
            Assert.Equal((batchId, w2, 1, 4, tDelete), (w1Items[1].MovedBatchId, w1Items[1].PrevWeekId, w1Items[1].PrevPosition, w1Items[1].RowVersion, w1Items[1].UpdatedAt));
            Assert.Equal((batchId, w2, 2, 6, tDelete), (w1Items[2].MovedBatchId, w1Items[2].PrevWeekId, w1Items[2].PrevPosition, w1Items[2].RowVersion, w1Items[2].UpdatedAt));
            Assert.Equal((batchId, w2, 3, 2, tDelete), (w1Items[3].MovedBatchId, w1Items[3].PrevWeekId, w1Items[3].PrevPosition, w1Items[3].RowVersion, w1Items[3].UpdatedAt));

            // Mục đã ở thùng rác từ trước giữ nguyên lô cũ.
            var oldTrashed = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == mOldTrashed, Ct);
            Assert.Equal((oldBatch, BaseTime.AddDays(-1), 7), (oldTrashed.DeletedBatchId, oldTrashed.DeletedAt, oldTrashed.RowVersion));

            // Chuyển mục không gỡ liên kết ghi chú/lỗi.
            Assert.Equal(m1, (await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteOnM1, Ct)).ItemId);
            Assert.Equal(m1, (await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Id == errOnM1, Ct)).ItemId);

            // Nhật ký xóa tuần có cả batchId và structureVersion sau xóa.
            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == w2, Ct);
            Assert.Equal(ActivityEntityType.Week, log.EntityType);
            Assert.Equal(ActivityAction.Deleted, log.Action);
            Assert.Equal(r, log.RoadmapId);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal(batchId, afterDoc.RootElement.GetProperty("batchId").GetGuid());
            Assert.Equal(6, afterDoc.RootElement.GetProperty("structureVersion").GetInt32());
        }

        // TC-202 (phần a): tab giữ phiên bản cũ (3) sửa M1 thì nhận 409 kèm phiên bản hiện tại (4).
        using (var patchClient = host.Api.CreateBffClient(clientIp: "10.23.1.2"))
        {
            patchClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            using var conflictRes = await patchClient.PatchAsJsonAsync($"/api/items/{m1}", new { title = "Tên cũ", version = 3 }, Ct);
            var body = await ProblemAssert.IsAsync(conflictRes, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(4, body.GetProperty("currentVersion").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal("M1", (await db.Items.AsNoTracking().SingleAsync(i => i.Id == m1, Ct)).Title);
        }

        // Tuần rỗng (hoặc chỉ có mục đã ở thùng rác) xóa không cần itemsAction; structureVersion = 0 hợp lệ.
        var rEmpty = await SeedRoadmapAsync(userA.Id, "Rỗng", BaseTime, structureVersion: 0);
        var wOnlyTrashed = await SeedWeekAsync(userA.Id, rEmpty, position: 1, name: "Chỉ mục xóa");
        var onlyTrashedBatch = Guid.CreateVersion7();
        var itemAlreadyTrashed = await SeedItemAsync(userA.Id, rEmpty, wOnlyTrashed, position: 1, "Đã xóa", ItemStatus.Todo, deletedAt: BaseTime.AddDays(-2), deletedBatchId: onlyTrashedBatch);
        using (var emptyRes = await DeleteWeekAsync(tokenA, wOnlyTrashed, "?structureVersion=0"))
        {
            Assert.Equal(HttpStatusCode.OK, emptyRes.StatusCode);
            var body = await emptyRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(JsonValueKind.Null, body.GetProperty("roadmapPercent").ValueKind);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(onlyTrashedBatch, (await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == itemAlreadyTrashed, Ct)).DeletedBatchId);
        }
    }

    [Fact]
    public async Task TC18b_TC163_Xoa_tuan_bo_thung_rac_go_lien_ket_va_giu_lo_cu()
    {
        // Đổi gỡ liên kết trước xóa mục, đổi row_version của mục/ghi chú hoặc ghi đè lô cũ thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var r = await SeedRoadmapAsync(user.Id, "TC-18b", BaseTime, structureVersion: 1);
        var w1 = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần 1");
        var m1 = await SeedItemAsync(user.Id, r, w1, position: 1, "M1", ItemStatus.Done, rowVersion: 2, movedBatchId: Guid.CreateVersion7(), prevWeekId: w1, prevPosition: 2);
        var m2 = await SeedItemAsync(user.Id, r, w1, position: 2, "M2", ItemStatus.Todo, rowVersion: 3);
        var oldBatch = Guid.CreateVersion7();
        var mOld = await SeedItemAsync(user.Id, r, w1, position: 3, "Cũ", ItemStatus.Todo, rowVersion: 9, deletedAt: BaseTime.AddDays(-1), deletedBatchId: oldBatch);

        var n1 = await SeedNoteAsync(user.Id, m1, "N1", rowVersion: 4, updatedAt: BaseTime.AddSeconds(-10));
        var n2 = await SeedNoteAsync(user.Id, m2, "N2", rowVersion: 5, updatedAt: BaseTime.AddSeconds(-20));
        var e1 = await SeedErrorLogAsync(user.Id, m1, "E1", rowVersion: 6, updatedAt: BaseTime.AddSeconds(-30));

        var tDelete = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(tDelete);
        var orderRecorder = new SqlOrderRecorderInterceptor();
        Guid batchId;
        await using (var customApi = CreateCustomHost(orderRecorder))
        using (var client = customApi.CreateBffClient(clientIp: "10.23.2.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.DeleteAsync($"/api/weeks/{w1}?itemsAction=trash&structureVersion=1", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(2, body.GetProperty("unlinkedNotes").GetInt32());
            Assert.Equal(1, body.GetProperty("unlinkedErrorLogs").GetInt32());
            Assert.Equal(2, body.GetProperty("structureVersion").GetInt32());
            Assert.Equal(JsonValueKind.Null, body.GetProperty("roadmapPercent").ValueKind);
        }

        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE notes");
        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE error_logs");

        await using var db = database.CreateContext();
        var weekDeleted = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == w1, Ct);
        Assert.Equal((tDelete, batchId), (weekDeleted.DeletedAt, weekDeleted.DeletedBatchId));

        var d1 = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == m1, Ct);
        var d2 = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == m2, Ct);
        Assert.Equal((batchId, 2, (Guid?)null, (Guid?)null, (int?)null), (d1.DeletedBatchId, d1.RowVersion, d1.MovedBatchId, d1.PrevWeekId, d1.PrevPosition));
        Assert.Equal((batchId, 3), (d2.DeletedBatchId, d2.RowVersion));

        var oldStored = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == mOld, Ct);
        Assert.Equal((oldBatch, BaseTime.AddDays(-1)), (oldStored.DeletedBatchId, oldStored.DeletedAt));

        Assert.Equal((null, m1, batchId, tDelete, 4, BaseTime.AddSeconds(-10)),
            await db.Notes.AsNoTracking().Where(n => n.Id == n1).Select(n => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(n.ItemId, n.PrevItemId, n.UnlinkedBatchId, n.UnlinkedAt, n.RowVersion, n.UpdatedAt)).SingleAsync(Ct));
        Assert.Equal((null, m2, batchId, tDelete, 5, BaseTime.AddSeconds(-20)),
            await db.Notes.AsNoTracking().Where(n => n.Id == n2).Select(n => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(n.ItemId, n.PrevItemId, n.UnlinkedBatchId, n.UnlinkedAt, n.RowVersion, n.UpdatedAt)).SingleAsync(Ct));
        Assert.Equal((null, m1, batchId, tDelete, 6, BaseTime.AddSeconds(-30)),
            await db.ErrorLogs.AsNoTracking().Where(e => e.Id == e1).Select(e => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(e.ItemId, e.PrevItemId, e.UnlinkedBatchId, e.UnlinkedAt, e.RowVersion, e.UpdatedAt)).SingleAsync(Ct));
    }

    [Fact]
    public async Task TC162_Xoa_tuan_khoa_hai_tuan_thu_tu_id_va_song_song_khong_ket_cheo()
    {
        // Đảo thứ tự khóa hai tuần, bỏ khóa tuần đích hoặc gây kẹt chéo khi hai lệnh xóa ngược chiều thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // Phần 1: khóa tuần nguồn và tuần đích theo id tăng dần.
        var rOrder = await SeedRoadmapAsync(user.Id, "Thứ tự xóa tuần", BaseTime, structureVersion: 0);
        var wa = await SeedWeekAsync(user.Id, rOrder, position: 1, name: "WA");
        var wb = await SeedWeekAsync(user.Id, rOrder, position: 2, name: "WB");
        var (wLow, wHigh) = string.CompareOrdinal(wa.ToString("D"), wb.ToString("D")) < 0 ? (wa, wb) : (wb, wa);
        await SeedItemAsync(user.Id, rOrder, wHigh, position: 1, "Chuyển sang low", ItemStatus.Todo);

        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var lockLow = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE", lockConn, tx))
            {
                lockLow.Parameters.AddWithValue("id", wLow);
                Assert.Equal(wLow, await lockLow.ExecuteScalarAsync(Ct));
            }

            var deleteTask = DeleteWeekAsync(token, wHigh, $"?itemsAction=move&targetWeekId={wLow}&structureVersion=0");
            var waited = await WaitForBlockedByPidAsync(database.ApiConnectionString, lockConn.ProcessID, "weeks", deleteTask, Ct);
            if (waited)
            {
                await using var checkHighNotLocked = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE NOWAIT", lockConn, tx);
                checkHighNotLocked.Parameters.AddWithValue("id", wHigh);
                Assert.Equal(wHigh, await checkHighNotLocked.ExecuteScalarAsync(Ct));
            }

            await tx.CommitAsync(Ct);
            Assert.True(waited, "DELETE tuần phải khóa hai tuần theo id tăng dần.");
            using var res = await deleteTask;
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        // Phần 2: xóa tuần đích đúng lúc xóa tuần nguồn chuyển mục vào nó -> chờ khóa rồi trả 400.
        var rTarget = await SeedRoadmapAsync(user.Id, "Xóa tuần đích", BaseTime, structureVersion: 0);
        var wTarget = await SeedWeekAsync(user.Id, rTarget, position: 1, name: "Đích");
        var wSource = await SeedWeekAsync(user.Id, rTarget, position: 2, name: "Nguồn");
        await SeedItemAsync(user.Id, rTarget, wSource, position: 1, "Mục", ItemStatus.Todo);

        await using (var trashConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await trashConn.OpenAsync(Ct);
            await using var tx = await trashConn.BeginTransactionAsync(Ct);
            await using (var trash = new NpgsqlCommand("UPDATE weeks SET deleted_at = now() WHERE id = @id", trashConn, tx))
            {
                trash.Parameters.AddWithValue("id", wTarget);
                Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
            }

            var deleteTask = DeleteWeekAsync(token, wSource, $"?itemsAction=move&targetWeekId={wTarget}&structureVersion=0");
            var waited = await WaitForBlockedByPidAsync(database.ApiConnectionString, trashConn.ProcessID, "weeks", deleteTask, Ct);
            await tx.CommitAsync(Ct);
            Assert.True(waited, "DELETE tuần phải chờ khóa dòng tuần đích.");
            using var res = await deleteTask;
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("targetWeekId", out _));
        }

        // Phần 3: xóa tuần 1->2 đồng thời với xóa tuần 2->1 -> một 200, một 404/409, không 500.
        for (var round = 0; round < 5; round++)
        {
            var rOp = await SeedRoadmapAsync(user.Id, $"Ngược chiều {round}", BaseTime, structureVersion: 0);
            var w1 = await SeedWeekAsync(user.Id, rOp, position: 1, name: "W1");
            var w2 = await SeedWeekAsync(user.Id, rOp, position: 2, name: "W2");
            await SeedItemAsync(user.Id, rOp, w1, position: 1, "M1", ItemStatus.Todo);
            await SeedItemAsync(user.Id, rOp, w2, position: 1, "M2", ItemStatus.Todo);

            var t1 = DeleteWeekAsync(token, w1, $"?itemsAction=move&targetWeekId={w2}&structureVersion=0", $"10.23.5.{round}");
            var t2 = DeleteWeekAsync(token, w2, $"?itemsAction=move&targetWeekId={w1}&structureVersion=0", $"10.23.6.{round}");
            using var res1 = await t1;
            using var res2 = await t2;

            var statuses = new[] { res1.StatusCode, res2.StatusCode };
            Assert.Contains(HttpStatusCode.OK, statuses);
            var other = statuses[0] == HttpStatusCode.OK ? statuses[1] : statuses[0];
            Assert.True(other is HttpStatusCode.NotFound or HttpStatusCode.Conflict, $"Mong đợi 404 hoặc 409 nhưng nhận {other}.");

            await using var db = database.CreateContext();
            var orphaned = await db.Items.AsNoTracking()
                .AnyAsync(i => i.RoadmapId == rOp && !db.Weeks.Any(w => w.Id == i.WeekId), Ct);
            Assert.False(orphaned, "Không được còn mục chưa xóa nằm trong tuần đã xóa.");
        }
    }

    [Fact]
    public async Task TC14_TC163_Xoa_lo_trinh_cung_lo_giu_updated_at_va_giu_lo_cu()
    {
        // Đổi updated_at lộ trình, ghi đè lô cũ, gỡ liên kết trước khi xóa mục hoặc không chặn xóa trùng thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var r = await SeedRoadmapAsync(user.Id, "Xóa L1", BaseTime, structureVersion: 3);
        var wLive = await SeedWeekAsync(user.Id, r, position: 1, name: "Tuần sống");
        var oldWeekBatch = Guid.CreateVersion7();
        var wOld = await SeedWeekAsync(user.Id, r, position: 2, name: "Tuần cũ", deletedAt: BaseTime.AddDays(-2), deletedBatchId: oldWeekBatch);

        var mLive = await SeedItemAsync(
            user.Id, r, wLive, position: 1, "Mục sống", ItemStatus.Done, rowVersion: 2,
            movedBatchId: Guid.CreateVersion7(), prevWeekId: wOld, prevPosition: 1);
        var oldItemBatch = Guid.CreateVersion7();
        var mOld = await SeedItemAsync(user.Id, r, wLive, position: 2, "Mục cũ", ItemStatus.Todo, deletedAt: BaseTime.AddDays(-1), deletedBatchId: oldItemBatch);

        var n1 = await SeedNoteAsync(user.Id, mLive, "N1", rowVersion: 3, updatedAt: BaseTime.AddSeconds(-15));
        var n2 = await SeedNoteAsync(user.Id, mLive, "N2", rowVersion: 4, updatedAt: BaseTime.AddSeconds(-25));
        var e1 = await SeedErrorLogAsync(user.Id, mLive, "E1", rowVersion: 5, updatedAt: BaseTime.AddSeconds(-35));

        var tDelete = BaseTime.AddMinutes(3);
        host.Clock.SetUtcNow(tDelete);
        var orderRecorder = new SqlOrderRecorderInterceptor();
        Guid batchId;
        await using (var customApi = CreateCustomHost(orderRecorder))
        using (var client = customApi.CreateBffClient(clientIp: "10.23.3.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.DeleteAsync($"/api/roadmaps/{r}", Ct);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            batchId = body.GetProperty("batchId").GetGuid();
            Assert.Equal(tDelete.AddSeconds(10), body.GetProperty("undoExpiresAt").GetDateTimeOffset());
            Assert.Equal(2, body.GetProperty("unlinkedNotes").GetInt32());
            Assert.Equal(1, body.GetProperty("unlinkedErrorLogs").GetInt32());
        }

        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE notes");
        orderRecorder.AssertExecutedBefore("UPDATE items", "UPDATE error_logs");

        await using (var db = database.CreateContext())
        {
            var rStored = await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == r, Ct);
            Assert.Equal((tDelete, batchId, BaseTime, 3), (rStored.DeletedAt, rStored.DeletedBatchId, rStored.UpdatedAt, rStored.StructureVersion));

            var wLiveStored = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == wLive, Ct);
            Assert.Equal((tDelete, batchId), (wLiveStored.DeletedAt, wLiveStored.DeletedBatchId));
            var wOldStored = await db.Weeks.IgnoreQueryFilters().AsNoTracking().SingleAsync(w => w.Id == wOld, Ct);
            Assert.Equal((BaseTime.AddDays(-2), oldWeekBatch), (wOldStored.DeletedAt, wOldStored.DeletedBatchId));

            var mLiveStored = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == mLive, Ct);
            Assert.Equal((tDelete, batchId, 2, (Guid?)null, (Guid?)null, (int?)null),
                (mLiveStored.DeletedAt, mLiveStored.DeletedBatchId, mLiveStored.RowVersion, mLiveStored.MovedBatchId, mLiveStored.PrevWeekId, mLiveStored.PrevPosition));
            var mOldStored = await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == mOld, Ct);
            Assert.Equal((BaseTime.AddDays(-1), oldItemBatch), (mOldStored.DeletedAt, mOldStored.DeletedBatchId));

            Assert.Equal((null, mLive, batchId, tDelete, 3, BaseTime.AddSeconds(-15)),
                await db.Notes.AsNoTracking().Where(n => n.Id == n1).Select(n => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(n.ItemId, n.PrevItemId, n.UnlinkedBatchId, n.UnlinkedAt, n.RowVersion, n.UpdatedAt)).SingleAsync(Ct));
            Assert.Equal((null, mLive, batchId, tDelete, 4, BaseTime.AddSeconds(-25)),
                await db.Notes.AsNoTracking().Where(n => n.Id == n2).Select(n => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(n.ItemId, n.PrevItemId, n.UnlinkedBatchId, n.UnlinkedAt, n.RowVersion, n.UpdatedAt)).SingleAsync(Ct));
            Assert.Equal((null, mLive, batchId, tDelete, 5, BaseTime.AddSeconds(-35)),
                await db.ErrorLogs.AsNoTracking().Where(e => e.Id == e1).Select(e => new ValueTuple<Guid?, Guid?, Guid?, DateTimeOffset?, int, DateTimeOffset>(e.ItemId, e.PrevItemId, e.UnlinkedBatchId, e.UnlinkedAt, e.RowVersion, e.UpdatedAt)).SingleAsync(Ct));

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == r, Ct);
            Assert.Equal(ActivityEntityType.Roadmap, log.EntityType);
            Assert.Equal(ActivityAction.Deleted, log.Action);
            Assert.Equal(r, log.RoadmapId);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal(batchId, afterDoc.RootElement.GetProperty("batchId").GetGuid());
        }

        // Xóa lộ trình rỗng -> 200; hai lần xóa lộ trình đồng thời -> một 200, một 404, một nhật ký.
        var rEmpty = await SeedRoadmapAsync(user.Id, "Rỗng", BaseTime);
        var pause = new PauseFirstActivityLogInterceptor();
        await using (var customApi = CreateCustomHost(pause))
        using (var client1 = customApi.CreateBffClient(clientIp: "10.23.4.1"))
        using (var client2 = host.Api.CreateBffClient(clientIp: "10.23.4.2"))
        {
            client1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            client2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var task1 = client1.DeleteAsync($"/api/roadmaps/{rEmpty}", Ct);
            try
            {
                await pause.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
                var task2 = client2.DeleteAsync($"/api/roadmaps/{rEmpty}", Ct);
                var waited = await WaitForBlockedByPidAsync(database.ApiConnectionString, pause.BlockingPid, "roadmaps", task2, Ct);
                pause.Release();

                Assert.True(waited, "DELETE lộ trình thứ hai phải chờ khóa dòng roadmaps.");
                using var res1 = await task1;
                using var res2 = await task2;

                Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
                var body = await res1.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(0, body.GetProperty("unlinkedNotes").GetInt32());
                Assert.Equal(0, body.GetProperty("unlinkedErrorLogs").GetInt32());
                await ProblemAssert.IsAsync(res2, HttpStatusCode.NotFound, "not_found");
            }
            finally
            {
                pause.Release();
            }
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == rEmpty, Ct));
        }
    }

    [Fact]
    public async Task TC98_Xoa_muc_tuan_lo_trinh_cua_nguoi_khac_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id, bỏ lọc deleted_at hoặc không rollback khi ghi nhật ký lỗi thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var rTrashed = await SeedRoadmapAsync(userA.Id, "R xóa", BaseTime, deletedAt: BaseTime);
        var wInTrashedR = await SeedWeekAsync(userA.Id, rTrashed, position: 1, name: "W trong R xóa");
        var mInTrashedR = await SeedItemAsync(userA.Id, rTrashed, wInTrashedR, position: 1, "M trong R xóa", ItemStatus.Todo);

        var rA = await SeedRoadmapAsync(userA.Id, "R A", BaseTime, structureVersion: 1);
        var wTrashed = await SeedWeekAsync(userA.Id, rA, position: 1, name: "W xóa", deletedAt: BaseTime);
        var mInTrashedW = await SeedItemAsync(userA.Id, rA, wTrashed, position: 1, "M trong W xóa", ItemStatus.Todo);
        var wLive = await SeedWeekAsync(userA.Id, rA, position: 2, name: "W sống");
        var mTrashed = await SeedItemAsync(userA.Id, rA, wLive, position: 1, "M xóa", ItemStatus.Todo, deletedAt: BaseTime);
        var mLive = await SeedItemAsync(userA.Id, rA, wLive, position: 1, "M sống", ItemStatus.Todo);

        var rB = await SeedRoadmapAsync(userB.Id, "R B", BaseTime);
        var wB = await SeedWeekAsync(userB.Id, rB, position: 1, name: "W B");
        var mB = await SeedItemAsync(userB.Id, rB, wB, position: 1, "M B", ItemStatus.Todo);

        await AssertIdentical404Async(tokenA,
            $"/api/items/{missingId}", $"/api/items/{mTrashed}", $"/api/items/{mInTrashedW}", $"/api/items/{mInTrashedR}", $"/api/items/{mB}");
        await AssertIdentical404Async(tokenA,
            $"/api/weeks/{missingId}?structureVersion=0",
            $"/api/weeks/{wTrashed}?structureVersion=0",
            $"/api/weeks/{wInTrashedR}?structureVersion=0",
            $"/api/weeks/{wB}?structureVersion=0");
        await AssertIdentical404Async(tokenA,
            $"/api/roadmaps/{missingId}", $"/api/roadmaps/{rTrashed}", $"/api/roadmaps/{rB}");

        // Thiếu Bearer -> 401 cho cả 3 API xóa.
        using (var unauth = host.Api.CreateBffClient(clientIp: "10.23.7.1"))
        {
            foreach (var path in new[] { $"/api/items/{mLive}", $"/api/weeks/{wLive}?structureVersion=1", $"/api/roadmaps/{rA}" })
            {
                using var res = await unauth.DeleteAsync(path, Ct);
                await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
            }
        }

        // Lỗi ghi activity_logs phải rollback cả 3 API xóa.
        var noteLive = await SeedNoteAsync(userA.Id, mLive, "N sống", rowVersion: 1, updatedAt: BaseTime);
        var failLog = new FailActivityLogInsertInterceptor();
        await using (var customApi = CreateCustomHost(failLog))
        using (var client = customApi.CreateBffClient(clientIp: "10.23.7.2"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            foreach (var path in new[] { $"/api/items/{mLive}", $"/api/weeks/{wLive}?itemsAction=trash&structureVersion=1", $"/api/roadmaps/{rA}" })
            {
                failLog.Reset();
                using var res = await client.DeleteAsync(path, Ct);
                await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
                Assert.True(failLog.Triggered, $"Interceptor phải chặn ghi activity_logs cho {path}.");
            }
        }

        await using var db = database.CreateContext();
        Assert.NotNull(await db.Roadmaps.AsNoTracking().SingleOrDefaultAsync(x => x.Id == rB, Ct));
        Assert.NotNull(await db.Weeks.AsNoTracking().SingleOrDefaultAsync(x => x.Id == wB, Ct));
        Assert.NotNull(await db.Items.AsNoTracking().SingleOrDefaultAsync(x => x.Id == mB, Ct));
        Assert.NotNull(await db.Roadmaps.AsNoTracking().SingleOrDefaultAsync(x => x.Id == rA, Ct));
        Assert.NotNull(await db.Weeks.AsNoTracking().SingleOrDefaultAsync(x => x.Id == wLive, Ct));
        Assert.NotNull(await db.Items.AsNoTracking().SingleOrDefaultAsync(x => x.Id == mLive, Ct));
        Assert.Equal(mLive, (await db.Notes.AsNoTracking().SingleAsync(n => n.Id == noteLive, Ct)).ItemId);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == rA, Ct));
    }

    private async Task AssertIdentical404Async(string token, params string[] paths)
    {
        JsonElement first = default;
        foreach (var path in paths)
        {
            using var client = host.Api.CreateBffClient(clientIp: "10.23.8.9");
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.DeleteAsync(path, Ct);
            var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            if (first.ValueKind == JsonValueKind.Undefined)
            {
                first = problem;
            }
            else
            {
                Assert.Equal(first.GetProperty("status").GetInt32(), problem.GetProperty("status").GetInt32());
                Assert.Equal(first.GetProperty("code").GetString(), problem.GetProperty("code").GetString());
                Assert.Equal(first.GetProperty("title").GetString(), problem.GetProperty("title").GetString());
                Assert.Equal(first.GetProperty("detail").GetString(), problem.GetProperty("detail").GetString());
            }
        }
    }

    private static async Task<bool> WaitForBlockedByPidAsync(
        string connectionString, int blockerPid, string table, Task requestTask, CancellationToken cancellationToken)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(5);)
        {
            await using var cmd = new NpgsqlCommand(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM pg_stat_activity
                    WHERE datname = current_database()
                      AND wait_event_type = 'Lock'
                      AND @blockerPid = ANY(pg_blocking_pids(pid))
                      AND query ILIKE @table)
                """,
                conn);
            cmd.Parameters.AddWithValue("blockerPid", blockerPid);
            cmd.Parameters.AddWithValue("table", $"%{table}%");
            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            if (requestTask.IsCompleted)
            {
                return false;
            }

            await Task.Delay(10, cancellationToken);
        }

        return false;
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "RoadmapDeleteTest/1.0", IPAddress.Parse("10.23.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> DeleteItemAsync(string token, Guid itemId)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.23.8.1");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.DeleteAsync($"/api/items/{itemId}", Ct);
    }

    private async Task<HttpResponseMessage> DeleteWeekAsync(string token, Guid weekId, string query, string clientIp = "10.23.8.2")
    {
        using var client = host.Api.CreateBffClient(clientIp: clientIp);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.DeleteAsync($"/api/weeks/{weekId}{query}", Ct);
    }

    private async Task<Guid> SeedRoadmapAsync(
        Guid userId, string title, DateTimeOffset time, int structureVersion = 0, DateTimeOffset? deletedAt = null)
    {
        var roadmap = new Roadmap
        {
            UserId = userId,
            Title = title,
            StructureVersion = structureVersion,
            DeletedAt = deletedAt,
            CreatedAt = time,
            UpdatedAt = time,
        };
        await using var db = database.CreateContext();
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);
        return roadmap.Id;
    }

    private async Task<Guid> SeedWeekAsync(
        Guid userId, Guid roadmapId, int position, string? name, int rowVersion = 0, DateTimeOffset? deletedAt = null, Guid? deletedBatchId = null)
    {
        var week = new Week
        {
            UserId = userId,
            RoadmapId = roadmapId,
            Position = position,
            Name = name,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            DeletedBatchId = deletedBatchId,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        await using var db = database.CreateContext();
        db.Weeks.Add(week);
        await db.SaveChangesAsync(Ct);
        return week.Id;
    }

    private async Task<Guid> SeedItemAsync(
        Guid userId,
        Guid roadmapId,
        Guid weekId,
        int position,
        string title,
        ItemStatus status,
        int rowVersion = 0,
        DateTimeOffset? deletedAt = null,
        Guid? deletedBatchId = null,
        Guid? movedBatchId = null,
        Guid? prevWeekId = null,
        int? prevPosition = null)
    {
        var item = new Item
        {
            UserId = userId,
            RoadmapId = roadmapId,
            WeekId = weekId,
            Position = position,
            Title = title,
            Status = status,
            CompletedAt = status == ItemStatus.Done ? BaseTime : null,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            DeletedBatchId = deletedBatchId,
            MovedBatchId = movedBatchId,
            PrevWeekId = prevWeekId,
            PrevPosition = prevPosition,
            CreatedAt = BaseTime,
            UpdatedAt = BaseTime,
        };
        await using var db = database.CreateContext();
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        return item.Id;
    }

    private async Task<Guid> SeedNoteAsync(
        Guid userId, Guid? itemId, string title, int rowVersion, DateTimeOffset updatedAt, DateTimeOffset? deletedAt = null)
    {
        var note = new Note
        {
            UserId = userId,
            ItemId = itemId,
            Title = title,
            ContentMd = "Nội dung ghi chú",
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

    private async Task<Guid> SeedErrorLogAsync(
        Guid userId, Guid? itemId, string symptom, int rowVersion, DateTimeOffset updatedAt, DateTimeOffset? deletedAt = null)
    {
        var errorLog = new ErrorLog
        {
            UserId = userId,
            ItemId = itemId,
            Symptom = symptom,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
            CreatedAt = updatedAt,
            UpdatedAt = updatedAt,
        };
        await using var db = database.CreateContext();
        db.ErrorLogs.Add(errorLog);
        await db.SaveChangesAsync(Ct);
        return errorLog.Id;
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

    public sealed class RoadmapDeleteHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class SqlOrderRecorderInterceptor : DbCommandInterceptor
    {
        private readonly ConcurrentQueue<string> _commands = new();

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            _commands.Enqueue(command.CommandText);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            _commands.Enqueue(command.CommandText);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        public void AssertExecutedBefore(string firstMarker, string secondMarker)
        {
            var list = _commands.ToArray();
            var firstIndex = Array.FindIndex(list, sql => sql.Contains(firstMarker, StringComparison.OrdinalIgnoreCase));
            var secondIndex = Array.FindIndex(list, sql => sql.Contains(secondMarker, StringComparison.OrdinalIgnoreCase));
            Assert.True(firstIndex >= 0, $"Không tìm thấy câu lệnh '{firstMarker}'.");
            Assert.True(secondIndex >= 0, $"Không tìm thấy câu lệnh '{secondMarker}'.");
            Assert.True(firstIndex < secondIndex, $"'{firstMarker}' (bước {firstIndex}) phải chạy trước '{secondMarker}' (bước {secondIndex}).");
        }
    }

    private sealed class PauseFirstActivityLogInterceptor : DbCommandInterceptor
    {
        private int _paused;
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public int BlockingPid { get; private set; }

        public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Release() => _release.TrySetResult();

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            await MaybePauseAsync(command);
            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            await MaybePauseAsync(command);
            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private async Task MaybePauseAsync(DbCommand command)
        {
            if (command.CommandText.Contains("INSERT INTO activity_logs", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _paused, 1, 0) == 0)
            {
                BlockingPid = command.Connection is NpgsqlConnection npgsql ? npgsql.ProcessID : 0;
                Entered.TrySetResult();
                await _release.Task;
            }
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
