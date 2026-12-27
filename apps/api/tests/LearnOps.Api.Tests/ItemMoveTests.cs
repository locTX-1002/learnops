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

// FR-14, UC-07 A1, BR-19, BR-21, BR-23, BR-27, NFR-02, TC-17, TC-98, TC-162, TC-178, TC-179, TC-190b.
public sealed class ItemMoveTests : IClassFixture<ItemMoveTests.ItemMoveHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly ItemMoveHost host;

    public ItemMoveTests(ItemMoveHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC178_Chuyen_muc_trong_tuan_sang_tuan_khac_va_du_lieu_sai()
    {
        // Đổi tăng row_version mục khác khi đánh số lại, sai biên vị trí, lộ tuần đích hay bỏ kiểm version thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var roadmapId = await SeedRoadmapAsync(userA.Id, "TC-178", BaseTime, structureVersion: 2);
        var otherRoadmapId = await SeedRoadmapAsync(userA.Id, "Khác", BaseTime);
        var otherRoadmapWeek = await SeedWeekAsync(userA.Id, otherRoadmapId, position: 1, name: "Tuần X");
        var trashedWeek = await SeedWeekAsync(userA.Id, roadmapId, position: 9, name: "Đã xóa", deletedAt: BaseTime);

        var roadmapB = await SeedRoadmapAsync(userB.Id, "Của B", BaseTime);
        var weekB = await SeedWeekAsync(userB.Id, roadmapB, position: 1, name: "Tuần B");

        var w1 = await SeedWeekAsync(userA.Id, roadmapId, position: 1, name: "Tuần 1");
        var w2 = await SeedWeekAsync(userA.Id, roadmapId, position: 2, name: "Tuần 2");
        var wSingle = await SeedWeekAsync(userA.Id, roadmapId, position: 3, name: "Tuần đơn");

        var m1 = await SeedItemAsync(userA.Id, roadmapId, w1, position: 1, "M1", ItemStatus.Done, rowVersion: 1);
        var m2 = await SeedItemAsync(userA.Id, roadmapId, w1, position: 2, "M2", ItemStatus.Todo, rowVersion: 3, movedBatchId: Guid.CreateVersion7(), prevWeekId: w2, prevPosition: 1);
        var m3 = await SeedItemAsync(userA.Id, roadmapId, w1, position: 3, "M3", ItemStatus.Todo, rowVersion: 2);
        var p1 = await SeedItemAsync(userA.Id, roadmapId, w2, position: 1, "P1", ItemStatus.Done, rowVersion: 4);
        var p2 = await SeedItemAsync(userA.Id, roadmapId, w2, position: 2, "P2", ItemStatus.Todo, rowVersion: 5);
        var onlyItem = await SeedItemAsync(userA.Id, roadmapId, wSingle, position: 1, "Đơn", ItemStatus.Todo, rowVersion: 0);

        // (a1) Chuyển M2 lên vị trí 1 trong tuần 1 (bỏ targetWeekId = giữ nguyên tuần).
        var t1 = BaseTime.AddMinutes(1);
        host.Clock.SetUtcNow(t1);
        using (var res = await PostMoveItemAsync(tokenA, m2, new { position = 1, version = 3 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(m2, body.GetProperty("id").GetGuid());
            Assert.Equal(w1, body.GetProperty("weekId").GetGuid());
            Assert.Equal(1, body.GetProperty("position").GetInt32());
            Assert.Equal(4, body.GetProperty("version").GetInt32());
            Assert.Equal(33, body.GetProperty("sourceWeekPercent").GetInt32());
            Assert.Equal(33, body.GetProperty("targetWeekPercent").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var items = await db.Items.AsNoTracking().Where(i => i.WeekId == w1).OrderBy(i => i.Position).ToListAsync(Ct);
            Assert.Equal([m2, m1, m3], items.Select(i => i.Id).ToArray());
            Assert.Equal([1, 2, 3], items.Select(i => i.Position).ToArray());

            // M2 tăng version, cập nhật updated_at, xóa trắng 3 cột chờ hoàn tác.
            Assert.Equal(4, items[0].RowVersion);
            Assert.Equal(t1, items[0].UpdatedAt);
            Assert.Null(items[0].MovedBatchId);
            Assert.Null(items[0].PrevWeekId);
            Assert.Null(items[0].PrevPosition);

            // M1, M3 không đổi row_version và updated_at.
            Assert.Equal((1, BaseTime), (items[1].RowVersion, items[1].UpdatedAt));
            Assert.Equal((2, BaseTime), (items[2].RowVersion, items[2].UpdatedAt));

            var roadmap = await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct);
            Assert.Equal(t1, roadmap.UpdatedAt);
            Assert.Equal(2, roadmap.StructureVersion);

            var log = await db.ActivityLogs.AsNoTracking().SingleAsync(l => l.EntityId == m2, Ct);
            Assert.Equal(ActivityEntityType.Item, log.EntityType);
            Assert.Equal(ActivityAction.Moved, log.Action);
            Assert.Equal(roadmapId, log.RoadmapId);
            Assert.Equal(t1, log.OccurredAt);
            using var beforeDoc = JsonDocument.Parse(log.Before!);
            using var afterDoc = JsonDocument.Parse(log.After!);
            Assert.Equal((w1, 2), (beforeDoc.RootElement.GetProperty("weekId").GetGuid(), beforeDoc.RootElement.GetProperty("position").GetInt32()));
            Assert.Equal((w1, 1), (afterDoc.RootElement.GetProperty("weekId").GetGuid(), afterDoc.RootElement.GetProperty("position").GetInt32()));
        }

        // (a2) Chuyển M2 xuống cuối tuần 1 (vị trí n = 3) với targetWeekId tường minh.
        var t2 = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(t2);
        using (var res = await PostMoveItemAsync(tokenA, m2, new { targetWeekId = w1, position = 3, version = 4 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(3, body.GetProperty("position").GetInt32());
            Assert.Equal(5, body.GetProperty("version").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var items = await db.Items.AsNoTracking().Where(i => i.WeekId == w1).OrderBy(i => i.Position).ToListAsync(Ct);
            Assert.Equal([m1, m3, m2], items.Select(i => i.Id).ToArray());
            Assert.Equal((1, BaseTime), (items[0].RowVersion, items[0].UpdatedAt));
            Assert.Equal((2, BaseTime), (items[1].RowVersion, items[1].UpdatedAt));
            Assert.Equal((5, t2), (items[2].RowVersion, items[2].UpdatedAt));
        }

        // (b) Chuyển M2 sang tuần 2 vị trí 3 (n + 1).
        var t3 = BaseTime.AddMinutes(3);
        host.Clock.SetUtcNow(t3);
        using (var res = await PostMoveItemAsync(tokenA, m2, new { targetWeekId = w2, position = 3, version = 5 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(w2, body.GetProperty("weekId").GetGuid());
            Assert.Equal(3, body.GetProperty("position").GetInt32());
            Assert.Equal(6, body.GetProperty("version").GetInt32());
            Assert.Equal(50, body.GetProperty("sourceWeekPercent").GetInt32());
            Assert.Equal(33, body.GetProperty("targetWeekPercent").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var w1Items = await db.Items.AsNoTracking().Where(i => i.WeekId == w1).OrderBy(i => i.Position).ToListAsync(Ct);
            Assert.Equal([m1, m3], w1Items.Select(i => i.Id).ToArray());
            Assert.Equal([1, 2], w1Items.Select(i => i.Position).ToArray());
            Assert.All(w1Items, i => Assert.Equal(BaseTime, i.UpdatedAt));

            var w2Items = await db.Items.AsNoTracking().Where(i => i.WeekId == w2).OrderBy(i => i.Position).ToListAsync(Ct);
            Assert.Equal([p1, p2, m2], w2Items.Select(i => i.Id).ToArray());
            Assert.Equal([1, 2, 3], w2Items.Select(i => i.Position).ToArray());
            Assert.Equal((4, BaseTime), (w2Items[0].RowVersion, w2Items[0].UpdatedAt));
            Assert.Equal((5, BaseTime), (w2Items[1].RowVersion, w2Items[1].UpdatedAt));
            Assert.Equal((6, t3), (w2Items[2].RowVersion, w2Items[2].UpdatedAt));

            Assert.Equal(3, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == m2 && l.Action == ActivityAction.Moved, Ct));
        }

        // Chuyển mục cuối cùng khỏi wSingle -> sourceWeekPercent = null; biên version = 0 và target position = 1 hợp lệ.
        using (var res = await PostMoveItemAsync(tokenA, onlyItem, new { targetWeekId = w1, position = 1, version = 0 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(JsonValueKind.Null, body.GetProperty("sourceWeekPercent").ValueKind);
            Assert.Equal(33, body.GetProperty("targetWeekPercent").GetInt32());
            Assert.Equal(1, body.GetProperty("version").GetInt32());
        }

        // Chuyển ngược onlyItem về lại wSingle rỗng (n=0, nhận position=1).
        using (var res = await PostMoveItemAsync(tokenA, onlyItem, new { targetWeekId = wSingle, position = 1, version = 1 }))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        // (c) Biên lỗi: cùng tuần n=2 (từ chối 0, 3); khác tuần w2 n=3 (từ chối 0, 5); thiếu version; version -1.
        using (var p0 = await PostMoveItemAsync(tokenA, m1, new { position = 0, version = 1 }))
        {
            var body = await ProblemAssert.IsAsync(p0, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Vị trí ngoài khoảng.", body.GetProperty("errors").GetProperty("position")[0].GetString());
        }

        using (var p3Same = await PostMoveItemAsync(tokenA, m1, new { position = 3, version = 1 }))
        {
            var body = await ProblemAssert.IsAsync(p3Same, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Vị trí ngoài khoảng.", body.GetProperty("errors").GetProperty("position")[0].GetString());
        }

        using (var p0Diff = await PostMoveItemAsync(tokenA, m1, new { targetWeekId = w2, position = 0, version = 1 }))
        {
            var body = await ProblemAssert.IsAsync(p0Diff, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Vị trí ngoài khoảng.", body.GetProperty("errors").GetProperty("position")[0].GetString());
        }

        using (var p5Diff = await PostMoveItemAsync(tokenA, m1, new { targetWeekId = w2, position = 5, version = 1 }))
        {
            var body = await ProblemAssert.IsAsync(p5Diff, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Vị trí ngoài khoảng.", body.GetProperty("errors").GetProperty("position")[0].GetString());
        }

        using (var missingVer = await PostMoveItemJsonAsync(tokenA, m1, "{\"position\":2}"))
        {
            var body = await ProblemAssert.IsAsync(missingVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("version", out _));
        }

        using (var negVer = await PostMoveItemAsync(tokenA, m1, new { position = 2, version = -1 }))
        {
            var body = await ProblemAssert.IsAsync(negVer, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("version", out _));
        }

        // Tuần đích sai (UUID hỏng, khác lộ trình, thùng rác, của B) -> 400 cùng một câu báo (vi & en).
        var expectedBadTargetVi = new string?[] { null };
        foreach (var badTarget in new[] { "\"not-a-guid\"", $"\"{otherRoadmapWeek}\"", $"\"{trashedWeek}\"", $"\"{weekB}\"" })
        {
            using var resVi = await PostMoveItemJsonAsync(tokenA, m1, $"{{\"targetWeekId\":{badTarget},\"position\":1,\"version\":1}}", acceptLanguage: "vi");
            var bodyVi = await ProblemAssert.IsAsync(resVi, HttpStatusCode.BadRequest, "validation_failed");
            var msgVi = bodyVi.GetProperty("errors").GetProperty("targetWeekId")[0].GetString();
            expectedBadTargetVi[0] ??= msgVi;
            Assert.Equal(expectedBadTargetVi[0], msgVi);

            using var resEn = await PostMoveItemJsonAsync(tokenA, m1, $"{{\"targetWeekId\":{badTarget},\"position\":1,\"version\":1}}", acceptLanguage: "en");
            var bodyEn = await ProblemAssert.IsAsync(resEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Target week must belong to the same roadmap.", bodyEn.GetProperty("errors").GetProperty("targetWeekId")[0].GetString());
        }

        // (d) Phiên bản mục cũ -> 409 kèm currentVersion, DB không đổi.
        using (var stale = await PostMoveItemAsync(tokenA, m2, new { targetWeekId = w1, position = 1, version = 2 }))
        {
            var body = await ProblemAssert.IsAsync(stale, HttpStatusCode.Conflict, "version_conflict");
            Assert.Equal(6, body.GetProperty("currentVersion").GetInt32());
        }

        await using (var db = database.CreateContext())
        {
            var m2Stored = await db.Items.AsNoTracking().SingleAsync(i => i.Id == m2, Ct);
            Assert.Equal((w2, 3, 6), (m2Stored.WeekId, m2Stored.Position, m2Stored.RowVersion));
            Assert.Equal(3, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.EntityId == m2 && l.Action == ActivityAction.Moved, Ct));
        }
    }

    [Fact]
    public async Task TC190b_Chuyen_muc_ve_dung_cho_dang_dung_khong_ghi_DB_ke_ca_version_cu()
    {
        // Đổi kiểm version trước kiểm "không đổi gì" hoặc vẫn ghi DB/nhật ký thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var roadmapId = await SeedRoadmapAsync(user.Id, "TC-190b", BaseTime);
        var w1 = await SeedWeekAsync(user.Id, roadmapId, position: 1, name: "Tuần 1");
        var w2 = await SeedWeekAsync(user.Id, roadmapId, position: 2, name: "Tuần 2");
        var m = await SeedItemAsync(user.Id, roadmapId, w2, position: 1, "M", ItemStatus.Done, rowVersion: 4);
        await SeedItemAsync(user.Id, roadmapId, w2, position: 2, "M2", ItemStatus.Todo, rowVersion: 0);
        await SeedItemAsync(user.Id, roadmapId, w1, position: 1, "Khác", ItemStatus.Todo, rowVersion: 0);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(5));

        foreach (var payload in new object[]
        {
            new { targetWeekId = w2, position = 1, version = 4 },
            new { targetWeekId = w2, position = 1, version = 3 },
            new { position = 1, version = 1 },
        })
        {
            using var res = await PostMoveItemAsync(token, m, payload);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(m, body.GetProperty("id").GetGuid());
            Assert.Equal(w2, body.GetProperty("weekId").GetGuid());
            Assert.Equal(1, body.GetProperty("position").GetInt32());
            Assert.Equal(4, body.GetProperty("version").GetInt32());
            Assert.Equal(50, body.GetProperty("sourceWeekPercent").GetInt32());
            Assert.Equal(50, body.GetProperty("targetWeekPercent").GetInt32());
        }

        await using var db = database.CreateContext();
        var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == m, Ct);
        Assert.Equal((w2, 1, 4, BaseTime), (item.WeekId, item.Position, item.RowVersion, item.UpdatedAt));
        Assert.Equal(BaseTime, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == roadmapId, Ct)).UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == roadmapId, Ct));
    }

    [Fact]
    public async Task TC179_TC162_Chuyen_muc_song_song_thu_tu_khoa_hai_tuan_va_khoa_tuan_dich()
    {
        // Đảo thứ tự khóa hai tuần, bỏ khóa tuần đích hoặc gây kẹt chéo 40P01 thì đỏ.
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // Phần 1: chứng minh tất định khóa tuần theo id tăng dần (chuỗi UUID giống PostgreSQL).
        var rOrder = await SeedRoadmapAsync(user.Id, "Thứ tự khóa tuần", BaseTime);
        var wa = await SeedWeekAsync(user.Id, rOrder, position: 1, name: "Tuần A");
        var wb = await SeedWeekAsync(user.Id, rOrder, position: 2, name: "Tuần B");
        var (wLow, wHigh) = string.CompareOrdinal(wa.ToString("D"), wb.ToString("D")) < 0 ? (wa, wb) : (wb, wa);
        var movingItem = await SeedItemAsync(user.Id, rOrder, wHigh, position: 1, "Từ cao sang thấp", ItemStatus.Todo, rowVersion: 0);

        await using (var lockConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await lockConn.OpenAsync(Ct);
            await using var tx = await lockConn.BeginTransactionAsync(Ct);
            await using (var lockLow = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE", lockConn, tx))
            {
                lockLow.Parameters.AddWithValue("id", wLow);
                Assert.Equal(wLow, await lockLow.ExecuteScalarAsync(Ct));
            }

            var moveTask = PostMoveItemAsync(token, movingItem, new { targetWeekId = wLow, position = 1, version = 0 });
            var waited = await WaitForBlockedByPidAsync(database.ApiConnectionString, lockConn.ProcessID, "weeks", moveTask, Ct);
            if (waited)
            {
                // Nếu khóa sai thứ tự (khóa wHigh trước), câu NOWAIT này sẽ ném lỗi 55P03.
                await using var checkHighNotLocked = new NpgsqlCommand("SELECT id FROM weeks WHERE id = @id FOR UPDATE NOWAIT", lockConn, tx);
                checkHighNotLocked.Parameters.AddWithValue("id", wHigh);
                Assert.Equal(wHigh, await checkHighNotLocked.ExecuteScalarAsync(Ct));
            }

            await tx.CommitAsync(Ct);
            Assert.True(waited, "POST chuyển mục phải khóa tuần đích trước khi id tuần đích nhỏ hơn tuần nguồn.");
            using var res = await moveTask;
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        // Phần 2: TC-162 (a1) chuyển mục vào tuần đích đang bị xóa phải chờ khóa rồi trả 400.
        var rTarget = await SeedRoadmapAsync(user.Id, "Xóa tuần đích", BaseTime);
        var wTarget = await SeedWeekAsync(user.Id, rTarget, position: 1, name: "Đích sẽ xóa");
        var wSource = await SeedWeekAsync(user.Id, rTarget, position: 2, name: "Nguồn");
        var itemStay = await SeedItemAsync(user.Id, rTarget, wSource, position: 1, "Ở lại", ItemStatus.Todo, rowVersion: 0);

        await using (var trashConn = new NpgsqlConnection(database.ApiConnectionString))
        {
            await trashConn.OpenAsync(Ct);
            await using var tx = await trashConn.BeginTransactionAsync(Ct);
            await using (var trash = new NpgsqlCommand("UPDATE weeks SET deleted_at = now() WHERE id = @id", trashConn, tx))
            {
                trash.Parameters.AddWithValue("id", wTarget);
                Assert.Equal(1, await trash.ExecuteNonQueryAsync(Ct));
            }

            var moveIntoTrashedTask = PostMoveItemAsync(token, itemStay, new { targetWeekId = wTarget, position = 1, version = 0 });
            var waitedOnTarget = await WaitForBlockedByPidAsync(database.ApiConnectionString, trashConn.ProcessID, "weeks", moveIntoTrashedTask, Ct);
            await tx.CommitAsync(Ct);
            Assert.True(waitedOnTarget, "POST chuyển mục phải chờ khóa dòng tuần đích.");

            using var res = await moveIntoTrashedTask;
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("targetWeekId", out _));
        }

        await using (var db = database.CreateContext())
        {
            var stayed = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemStay, Ct);
            Assert.Equal((wSource, 1, 0), (stayed.WeekId, stayed.Position, stayed.RowVersion));
        }

        // Phần 3: TC-179 chuyển ngược chiều, xóa mục và thêm mục chạy song song qua nhiều lượt.
        for (var round = 0; round < 5; round++)
        {
            var rStress = await SeedRoadmapAsync(user.Id, $"Stress {round}", BaseTime);
            var w1 = await SeedWeekAsync(user.Id, rStress, position: 1, name: "Tuần 1");
            var w2 = await SeedWeekAsync(user.Id, rStress, position: 2, name: "Tuần 2");
            var a1 = await SeedItemAsync(user.Id, rStress, w1, position: 1, "A1", ItemStatus.Todo, rowVersion: 0);
            await SeedItemAsync(user.Id, rStress, w1, position: 2, "A2", ItemStatus.Todo, rowVersion: 0);
            var a3ToDelete = await SeedItemAsync(user.Id, rStress, w1, position: 3, "A3", ItemStatus.Todo, rowVersion: 0);
            var b1 = await SeedItemAsync(user.Id, rStress, w2, position: 1, "B1", ItemStatus.Todo, rowVersion: 0);
            await SeedItemAsync(user.Id, rStress, w2, position: 2, "B2", ItemStatus.Todo, rowVersion: 0);
            await SeedItemAsync(user.Id, rStress, w2, position: 3, "B3", ItemStatus.Todo, rowVersion: 0);

            var tasks = new[]
            {
                PostMoveItemAsync(token, a1, new { targetWeekId = w2, position = 1, version = 0 }, $"10.20.{round}.1"),
                PostMoveItemAsync(token, b1, new { targetWeekId = w1, position = 1, version = 0 }, $"10.20.{round}.2"),
                DeleteItemAsync(token, a3ToDelete, $"10.20.{round}.3"),
                PostItemAsync(token, w2, new { title = "Mới" }, $"10.20.{round}.4"),
            };

            var responses = await Task.WhenAll(tasks);
            try
            {
                foreach (var response in responses)
                {
                    Assert.NotEqual(HttpStatusCode.InternalServerError, response.StatusCode);
                }

                Assert.Equal(HttpStatusCode.OK, responses[0].StatusCode);
                Assert.Equal(HttpStatusCode.OK, responses[1].StatusCode);
                Assert.Equal(HttpStatusCode.OK, responses[2].StatusCode);
                Assert.Equal(HttpStatusCode.Created, responses[3].StatusCode);
            }
            finally
            {
                foreach (var response in responses)
                {
                    response.Dispose();
                }
            }

            await using var db = database.CreateContext();
            var w1Pos = await db.Items.AsNoTracking().Where(i => i.WeekId == w1).OrderBy(i => i.Position).Select(i => i.Position).ToListAsync(Ct);
            var w2Pos = await db.Items.AsNoTracking().Where(i => i.WeekId == w2).OrderBy(i => i.Position).Select(i => i.Position).ToListAsync(Ct);
            Assert.Equal(Enumerable.Range(1, w1Pos.Count).ToList(), w1Pos);
            Assert.Equal(Enumerable.Range(1, w2Pos.Count).ToList(), w2Pos);
        }
    }

    [Fact]
    public async Task TC98_Chuyen_muc_khong_ton_tai_thung_rac_nguoi_khac_tra_404_giong_nhau()
    {
        // Đổi bỏ lọc user_id, bỏ lọc deleted_at (cha/con) hoặc không rollback khi ghi nhật ký lỗi thì đỏ.
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        var missingId = Guid.CreateVersion7();
        var rTrashed = await SeedRoadmapAsync(userA.Id, "R xóa", BaseTime, deletedAt: BaseTime);
        var wInTrashedRoadmap = await SeedWeekAsync(userA.Id, rTrashed, position: 1, name: "W trong R xóa");
        var mInTrashedRoadmap = await SeedItemAsync(userA.Id, rTrashed, wInTrashedRoadmap, position: 1, "M trong R xóa", ItemStatus.Todo);

        var rA = await SeedRoadmapAsync(userA.Id, "R A", BaseTime);
        var wTrashed = await SeedWeekAsync(userA.Id, rA, position: 1, name: "W xóa", deletedAt: BaseTime);
        var mInTrashedWeek = await SeedItemAsync(userA.Id, rA, wTrashed, position: 1, "M trong W xóa", ItemStatus.Todo);
        var wLive = await SeedWeekAsync(userA.Id, rA, position: 2, name: "W sống");
        var wLive2 = await SeedWeekAsync(userA.Id, rA, position: 3, name: "W sống 2");
        var mTrashed = await SeedItemAsync(userA.Id, rA, wLive, position: 1, "M xóa", ItemStatus.Todo, deletedAt: BaseTime);
        var mLive1 = await SeedItemAsync(userA.Id, rA, wLive, position: 1, "Sống 1", ItemStatus.Todo, rowVersion: 2);
        var mLive2 = await SeedItemAsync(userA.Id, rA, wLive, position: 2, "Sống 2", ItemStatus.Todo, rowVersion: 3);

        var rB = await SeedRoadmapAsync(userB.Id, "R B", BaseTime);
        var wB = await SeedWeekAsync(userB.Id, rB, position: 1, name: "W B");
        var mB = await SeedItemAsync(userB.Id, rB, wB, position: 1, "M B", ItemStatus.Todo);

        JsonElement first = default;
        foreach (var targetId in new[] { missingId, mTrashed, mInTrashedWeek, mInTrashedRoadmap, mB })
        {
            using var res = await PostMoveItemAsync(tokenA, targetId, new { position = 1, version = 0 });
            var problem = await ProblemAssert.IsAsync(res, HttpStatusCode.NotFound, "not_found");
            if (first.ValueKind == JsonValueKind.Undefined)
            {
                first = problem;
            }
            else
            {
                AssertSameProblemExceptTraceId(first, problem);
            }
        }

        // Thiếu Bearer -> 401; JSON hỏng -> 400.
        using (var unauth = host.Api.CreateBffClient(clientIp: "10.21.1.1"))
        {
            using var res = await unauth.PostAsJsonAsync($"/api/items/{mLive1}/move", new { position = 1, version = 0 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        foreach (var bad in new[] { "null", "{", "", "{}" })
        {
            using var res = await PostMoveItemJsonAsync(tokenA, mLive1, bad);
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        // Lỗi ghi activity_logs phải rollback cả chuyển mục và đánh số lại.
        var failLog = new FailActivityLogInsertInterceptor();
        await using (var customApi = CreateCustomHost(failLog))
        using (var client = customApi.CreateBffClient(clientIp: "10.21.2.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
            host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
            using var res = await client.PostAsJsonAsync($"/api/items/{mLive1}/move", new { targetWeekId = wLive2, position = 1, version = 2 }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
            Assert.True(failLog.Triggered, "Interceptor phải chặn ghi activity_logs.");
        }

        await using var db = database.CreateContext();
        var itemB = await db.Items.AsNoTracking().SingleAsync(i => i.Id == mB, Ct);
        Assert.Equal((wB, 1, 0), (itemB.WeekId, itemB.Position, itemB.RowVersion));
        var item1 = await db.Items.AsNoTracking().SingleAsync(i => i.Id == mLive1, Ct);
        var item2 = await db.Items.AsNoTracking().SingleAsync(i => i.Id == mLive2, Ct);
        Assert.Equal((wLive, 1, 2, BaseTime), (item1.WeekId, item1.Position, item1.RowVersion, item1.UpdatedAt));
        Assert.Equal((wLive, 2, 3, BaseTime), (item2.WeekId, item2.Position, item2.RowVersion, item2.UpdatedAt));
        Assert.Equal(BaseTime, (await db.Roadmaps.AsNoTracking().SingleAsync(r => r.Id == rA, Ct)).UpdatedAt);
        Assert.Equal(0, await db.ActivityLogs.AsNoTracking().CountAsync(l => l.RoadmapId == rA, Ct));
    }

    private static void AssertSameProblemExceptTraceId(JsonElement expected, JsonElement actual)
    {
        Assert.Equal(expected.GetProperty("status").GetInt32(), actual.GetProperty("status").GetInt32());
        Assert.Equal(expected.GetProperty("code").GetString(), actual.GetProperty("code").GetString());
        Assert.Equal(expected.GetProperty("title").GetString(), actual.GetProperty("title").GetString());
        Assert.Equal(expected.GetProperty("detail").GetString(), actual.GetProperty("detail").GetString());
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
        var tokens = await sessions.CreateAsync(userId, "ItemMoveTest/1.0", IPAddress.Parse("10.20.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<HttpResponseMessage> PostMoveItemAsync(
        string token, Guid itemId, object payload, string clientIp = "10.20.8.1")
    {
        using var client = host.Api.CreateBffClient(clientIp: clientIp);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsJsonAsync($"/api/items/{itemId}/move", payload, Ct);
    }

    private async Task<HttpResponseMessage> PostMoveItemJsonAsync(
        string token, Guid itemId, string rawJson, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: "10.20.8.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsync($"/api/items/{itemId}/move", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
    }

    private async Task<HttpResponseMessage> PostItemAsync(string token, Guid weekId, object payload, string clientIp)
    {
        using var client = host.Api.CreateBffClient(clientIp: clientIp);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.PostAsJsonAsync($"/api/weeks/{weekId}/items", payload, Ct);
    }

    private async Task<HttpResponseMessage> DeleteItemAsync(string token, Guid itemId, string clientIp)
    {
        using var client = host.Api.CreateBffClient(clientIp: clientIp);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.DeleteAsync($"/api/items/{itemId}", Ct);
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
        Guid userId, Guid roadmapId, int position, string? name, int rowVersion = 0, DateTimeOffset? deletedAt = null)
    {
        var week = new Week
        {
            UserId = userId,
            RoadmapId = roadmapId,
            Position = position,
            Name = name,
            RowVersion = rowVersion,
            DeletedAt = deletedAt,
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

    public sealed class ItemMoveHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class FailActivityLogInsertInterceptor : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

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
