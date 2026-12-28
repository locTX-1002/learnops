using System.Net;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps;
using LearnOps.Job;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

// UC-06 A3, A5, BR-36: TC-64, TC-65d, TC-93, TC-137, TC-144. Job quét mọi người dùng nên chạy trên DB riêng.
public sealed class CleanupJobTests(CleanupJobTests.JobDatabase database) : IClassFixture<CleanupJobTests.JobDatabase>
{
    private static readonly DateTimeOffset Now = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC64_Xoa_cung_dung_muc_qua_30_ngay_va_chay_lai_an_toan()
    {
        var user = await AddUserAsync();
        var kept29 = await AddNoteAsync(user, Now.AddDays(-29));
        var keptExact = await AddNoteAsync(user, Now.AddDays(-30));
        var gone30 = await AddNoteAsync(user, Now.AddDays(-30).AddMinutes(-1));
        var gone31 = await AddNoteAsync(user, Now.AddDays(-31));
        var live = await AddNoteAsync(user, deletedAt: null);

        Assert.True(await RunJobAsync());
        await AssertStateAsync();
        Assert.True(await RunJobAsync());
        await AssertStateAsync();

        async Task AssertStateAsync()
        {
            await using var db = database.CreateContext();
            var left = await db.Notes.IgnoreQueryFilters().Where(n => n.UserId == user).Select(n => n.Id).ToListAsync(Ct);
            Assert.Equal(new[] { kept29, keptExact, live }.Order(), left.Order());
            var logs = await db.ActivityLogs.Where(a => a.UserId == user).ToListAsync(Ct);
            Assert.Equal(new[] { gone30, gone31 }.Order(), logs.Select(a => a.EntityId).Order());
            Assert.All(logs, a => Assert.Equal((ActivityAction.Purged, """{"via": "job"}"""), (a.Action, a.After)));
        }
    }

    [Fact]
    public async Task TC223_Bai_tap_xoa_rieng_qua_30_ngay_thi_xoa_han_ke_ca_khi_lo_trinh_con_trong_thung_rac()
    {
        var user = await AddUserAsync();
        var live = await AddRoadmapAsync(user, deletedAt: null);
        var trashed = await AddRoadmapAsync(user, Now.AddDays(-2));
        var recent = await AddRoadmapAsync(user, deletedAt: null);
        await AddHomeworkAsync(live, Now.AddDays(-31));
        await AddHomeworkAsync(trashed, Now.AddDays(-31));
        var kept = await AddHomeworkAsync(recent, Now.AddDays(-30));
        var active = await AddHomeworkAsync(live, deletedAt: null);

        Assert.True(await RunJobAsync());

        await using var db = database.CreateContext();
        var left = await db.Homeworks.IgnoreQueryFilters().Where(h => h.UserId == user).Select(h => h.Id).ToListAsync(Ct);
        Assert.Equal(new[] { kept, active }.Order(), left.Order());

        async Task<Guid> AddHomeworkAsync((Guid Roadmap, Guid Week, Guid Item) tree, DateTimeOffset? deletedAt)
        {
            var homework = new Homework
            {
                WeekId = tree.Week,
                RoadmapId = tree.Roadmap,
                UserId = user,
                BriefMd = "Đề",
                DeletedAt = deletedAt,
                CreatedAt = Now.AddDays(-40),
                UpdatedAt = Now.AddDays(-40),
            };
            await using var context = database.CreateContext();
            context.Homeworks.Add(homework);
            await context.SaveChangesAsync(Ct);
            return homework.Id;
        }
    }

    [Fact]
    public async Task Lo_trinh_qua_han_mat_ca_tuan_muc_lich_su_va_giu_lo_trinh_khac()
    {
        var user = await AddUserAsync();
        var expired = await AddRoadmapAsync(user, Now.AddDays(-31));
        var recent = await AddRoadmapAsync(user, Now.AddDays(-2));
        var live = await AddRoadmapAsync(user, deletedAt: null);
        Guid note;
        await using (var db = database.CreateContext())
        {
            foreach (var tree in new[] { expired, recent, live })
            {
                db.ActivityLogs.Add(new ActivityLog
                {
                    UserId = user,
                    RoadmapId = tree.Roadmap,
                    EntityType = ActivityEntityType.Item,
                    EntityId = tree.Item,
                    Action = ActivityAction.Created,
                    OccurredAt = Now.AddDays(-40),
                });
            }

            note = AddNote(db, user, deletedAt: null, prevItem: expired.Item, unlinkedAt: Now.AddSeconds(-5));
            await db.SaveChangesAsync(Ct);
        }

        Assert.True(await RunJobAsync());

        await using var check = database.CreateContext();
        var roadmaps = await check.Roadmaps.IgnoreQueryFilters().Where(r => r.UserId == user).Select(r => r.Id).ToListAsync(Ct);
        Assert.Equal(new[] { recent.Roadmap, live.Roadmap }.Order(), roadmaps.Order());
        Assert.Equal(2, await check.Weeks.IgnoreQueryFilters().CountAsync(w => w.UserId == user, Ct));
        Assert.Equal(2, await check.Items.IgnoreQueryFilters().CountAsync(i => i.UserId == user, Ct));
        var kept = await check.Notes.SingleAsync(n => n.Id == note, Ct);
        Assert.Equal((null, null, null), (kept.PrevItemId, kept.UnlinkedBatchId, kept.UnlinkedAt));
        var logs = await check.ActivityLogs.Where(a => a.UserId == user).ToListAsync(Ct);
        Assert.Equal(
            new[] { recent.Roadmap, live.Roadmap }.Order(),
            logs.Where(a => a.RoadmapId != null).Select(a => a.RoadmapId!.Value).Order());
        var purged = Assert.Single(logs, a => a.Action == ActivityAction.Purged);
        Assert.Equal((ActivityEntityType.Roadmap, expired.Roadmap, (Guid?)null), (purged.EntityType, purged.EntityId, purged.RoadmapId));
    }

    [Fact]
    public async Task Tuan_va_muc_xoa_rieng_qua_han_bi_xoa_con_lo_trinh_giu_nguyen()
    {
        var user = await AddUserAsync();
        var weekGone = await AddRoadmapAsync(user, deletedAt: null, weekDeletedAt: Now.AddDays(-31));
        var itemGone = await AddRoadmapAsync(user, deletedAt: null, itemDeletedAt: Now.AddDays(-31));
        var itemKept = await AddRoadmapAsync(user, deletedAt: null, itemDeletedAt: Now.AddDays(-3));

        Assert.True(await RunJobAsync());

        await using var db = database.CreateContext();
        Assert.Equal(3, await db.Roadmaps.CountAsync(r => r.UserId == user, Ct));
        var weeks = await db.Weeks.IgnoreQueryFilters().Where(w => w.UserId == user).Select(w => w.Id).ToListAsync(Ct);
        Assert.Equal(new[] { itemGone.Week, itemKept.Week }.Order(), weeks.Order());
        var items = await db.Items.IgnoreQueryFilters().Where(i => i.UserId == user).Select(i => i.Id).ToListAsync(Ct);
        Assert.Equal([itemKept.Item], items);

        // Mục đi cùng lô với tuần không phải dòng gốc nên không có nhật ký riêng.
        var purged = await db.ActivityLogs.Where(a => a.UserId == user).Select(a => a.EntityId).ToListAsync(Ct);
        Assert.Equal(new[] { weekGone.Week, itemGone.Item }.Order(), purged.Order());
    }

    [Theory]
    [InlineData(ActivityEntityType.Roadmap)]
    [InlineData(ActivityEntityType.Week)]
    [InlineData(ActivityEntityType.Item)]
    [InlineData(ActivityEntityType.Note)]
    [InlineData(ActivityEntityType.ErrorLog)]
    public async Task Khoi_phuc_roi_xoa_lai_sau_khi_liet_ke_thi_khong_bi_xoa_cung(ActivityEntityType type)
    {
        // Lúc liệt kê dòng đã quá hạn; tới lúc xóa thì nó vừa được đưa vào thùng rác lại hôm qua.
        var user = await AddUserAsync();
        var yesterday = Now.AddDays(-1);
        var id = type switch
        {
            ActivityEntityType.Roadmap => (await AddRoadmapAsync(user, yesterday)).Roadmap,
            ActivityEntityType.Week => (await AddRoadmapAsync(user, null, weekDeletedAt: yesterday)).Week,
            ActivityEntityType.Item => (await AddRoadmapAsync(user, null, itemDeletedAt: yesterday)).Item,
            ActivityEntityType.Note => await AddNoteAsync(user, yesterday),
            _ => await AddErrorLogAsync(user, yesterday),
        };
        using var host = BuildJob();
        await using var scope = host.Services.CreateAsyncScope();
        var source = scope.ServiceProvider.GetServices<ITrashSource>().Single(s => s.Handles(type));
        var db = scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(Ct);

        Assert.Equal(TrashStatus.Gone, (await source.PurgeAsync(user, type, id, Now.AddDays(-30), Ct)).Status);
        Assert.Equal(TrashStatus.Ok, (await source.PurgeAsync(user, type, id, Now, Ct)).Status);
    }

    [Fact]
    public async Task TC65d_TC93_Tag_mo_coi_bi_xoa_ngay_trong_lan_chay_xoa_loi_cuoi_cung()
    {
        var user = await AddUserAsync();
        await AddTagAsync(user, "cors", errorLog: null);
        await AddTagAsync(user, "ef", await AddErrorLogAsync(user, Now.AddDays(-5)));
        await AddTagAsync(user, "docker", await AddErrorLogAsync(user, Now.AddDays(-31)));
        await AddTagAsync(user, "live", await AddErrorLogAsync(user, deletedAt: null));

        Assert.True(await RunJobAsync());
        Assert.Equal(["ef", "live"], await GetTagsAsync(user));
        Assert.True(await RunJobAsync());
        Assert.Equal(["ef", "live"], await GetTagsAsync(user));
    }

    [Fact]
    public async Task TC65d_Nhap_lai_tag_da_bi_don_thi_tao_tag_moi()
    {
        var user = await AddUserAsync();
        var oldTag = await AddTagAsync(user, "docker", await AddErrorLogAsync(user, Now.AddDays(-31)));
        Assert.True(await RunJobAsync());

        using var host = BuildJob();
        await using var scope = host.Services.CreateAsyncScope();
        var service = ActivatorUtilities.CreateInstance<ErrorLogService>(scope.ServiceProvider);
        await service.CreateAsync(user, "Lỗi mới", null, null, ["docker"], null, Ct);

        await using var db = database.CreateContext();
        var tag = await db.Tags.SingleAsync(t => t.UserId == user, Ct);
        Assert.Equal("docker", tag.Name);
        Assert.NotEqual(oldTag, tag.Id);
    }

    [Fact]
    public async Task Xoa_cung_tuan_khong_ket_cheo_voi_tu_luu_ghi_chu()
    {
        // Tự lưu khóa mục rồi mới khóa ghi chú (BR-23). Lúc xóa tuần đang chờ khóa mục đã chuyển đi,
        // khóa ngoại của nó phải chưa chạm ghi chú, nếu không hai bên chờ nhau.
        var user = await AddUserAsync();
        var tree = await AddRoadmapAsync(user, deletedAt: null, weekDeletedAt: Now.AddDays(-31));
        Guid movedItem, note;
        await using (var db = database.CreateContext())
        {
            var target = new Week { UserId = user, RoadmapId = tree.Roadmap, Position = 1, CreatedAt = Now, UpdatedAt = Now };
            db.Weeks.Add(target);
            await db.SaveChangesAsync(Ct);
            var item = NewItem(user, tree.Roadmap, target.Id, Now);
            item.MovedBatchId = Guid.NewGuid();
            item.PrevWeekId = tree.Week;
            item.PrevPosition = 1;
            db.Items.Add(item);
            movedItem = item.Id;
            note = AddNote(db, user, deletedAt: null, prevItem: tree.Item, unlinkedAt: Now.AddDays(-31));
            await db.SaveChangesAsync(Ct);
        }

        await using var saving = new NpgsqlConnection(database.For("learnops_api"));
        await saving.OpenAsync(Ct);
        await using var tx = await saving.BeginTransactionAsync(Ct);
        await ExecuteAsync("SELECT id FROM items WHERE id = @id FOR SHARE", movedItem);
        var job = RunJobAsync();
        await WaitUntilBlockedByAsync(saving.ProcessID, job);
        await ExecuteAsync("SELECT id FROM notes WHERE id = @id FOR NO KEY UPDATE", note);
        await tx.CommitAsync(Ct);

        Assert.True(await job.WaitAsync(TimeSpan.FromSeconds(20), Ct));
        await using var check = database.CreateContext();
        Assert.False(await check.Weeks.IgnoreQueryFilters().AnyAsync(w => w.Id == tree.Week, Ct));

        async Task ExecuteAsync(string sql, Guid id)
        {
            await using var cmd = new NpgsqlCommand(sql, saving, tx);
            cmd.Parameters.AddWithValue("id", id);
            Assert.Equal(id, await cmd.ExecuteScalarAsync(Ct));
        }
    }

    [Fact]
    public async Task Tag_dang_duoc_gan_vao_loi_thi_job_bo_qua_khong_cho_va_khong_xoa()
    {
        var user = await AddUserAsync();
        var errorLog = await AddErrorLogAsync(user, deletedAt: null);
        var tag = await AddTagAsync(user, "dang-gan", errorLog: null);

        await using (var saving = database.CreateContext())
        {
            await using var tx = await saving.Database.BeginTransactionAsync(Ct);
            saving.Add(new ErrorLogTag { ErrorLogId = errorLog, TagId = tag });
            await saving.SaveChangesAsync(Ct);

            Assert.True(await RunJobAsync().WaitAsync(TimeSpan.FromSeconds(20), Ct));
            await tx.CommitAsync(Ct);
        }

        Assert.True(await RunJobAsync());
        Assert.Equal(["dang-gan"], await GetTagsAsync(user));
    }

    [Fact]
    public async Task TC93_Link_yeu_cau_dang_ky_va_phien_chi_mat_dong_qua_han()
    {
        var user = await AddUserAsync();
        var ended = new List<Guid>();
        await using (var db = database.CreateContext())
        {
            AddToken(db, user, "hết hạn 25 giờ", expiresAt: Now.AddHours(-25));
            AddToken(db, user, "hết hạn 23 giờ", expiresAt: Now.AddHours(-23));
            AddToken(db, user, "dùng 25 giờ", expiresAt: Now.AddDays(1), usedAt: Now.AddHours(-25));
            AddToken(db, user, "dùng 23 giờ", expiresAt: Now.AddDays(1), usedAt: Now.AddHours(-23));
            AddSignup(db, user, "hết hạn 25 giờ", expiresAt: Now.AddHours(-25));
            AddSignup(db, user, "hết hạn 23 giờ", expiresAt: Now.AddHours(-23));
            AddSignup(db, user, "dùng 25 giờ", expiresAt: Now.AddDays(1), usedAt: Now.AddHours(-25));
            AddSignup(db, user, "dùng 23 giờ", expiresAt: Now.AddDays(1), usedAt: Now.AddHours(-23));
            ended.Add(AddSession(db, user, "thu hồi 31 ngày", revokedAt: Now.AddDays(-31)));
            AddSession(db, user, "thu hồi 29 ngày", revokedAt: Now.AddDays(-29));
            ended.Add(AddSession(db, user, "hạn tuyệt đối qua 31 ngày", absolute: Now.AddDays(-31)));
            AddSession(db, user, "hạn tuyệt đối qua 29 ngày", absolute: Now.AddDays(-29));
            ended.Add(AddSession(db, user, "im 38 ngày", lastSeen: Now.AddDays(-38)));
            AddSession(db, user, "im 36 ngày", lastSeen: Now.AddDays(-36));
            AddSession(db, user, "đang dùng");
            await db.SaveChangesAsync(Ct);
        }

        for (var run = 0; run < 2; run++)
        {
            Assert.True(await RunJobAsync());
            await using var db = database.CreateContext();
            var tokens = await db.OneTimeTokens.Where(t => t.UserId == user).Select(t => t.TokenHash).ToListAsync(Ct);
            Assert.Equal(["dùng 23 giờ", "hết hạn 23 giờ"], tokens.Select(Label).Order(StringComparer.Ordinal));
            var signups = await db.SignupRequests.Where(s => s.Email == $"{user:N}@learnops.test").Select(s => s.TokenHash).ToListAsync(Ct);
            Assert.Equal(["dùng 23 giờ", "hết hạn 23 giờ"], signups.Select(Label).Order(StringComparer.Ordinal));
            var sessions = await db.Sessions.Where(s => s.UserId == user).ToListAsync(Ct);
            Assert.Equal(
                new[] { "hạn tuyệt đối qua 29 ngày", "im 36 ngày", "thu hồi 29 ngày", "đang dùng" }.Order(StringComparer.Ordinal),
                sessions.Select(s => s.UserAgent).Order(StringComparer.Ordinal));
            var ids = sessions.Select(s => s.Id).ToArray();
            Assert.Equal(4, await db.RefreshTokens.CountAsync(r => ids.Contains(r.SessionId), Ct));
            Assert.Equal(0, await db.RefreshTokens.CountAsync(r => ended.Contains(r.SessionId), Ct));
        }
    }

    [Fact]
    public async Task TC137_Khoa_dang_nhap_im_qua_1_ngay_bi_xoa_ke_ca_chua_tung_khoa()
    {
        var prefix = Guid.NewGuid().ToString("N");
        await using (var db = database.CreateContext())
        {
            Add("l1", 2, null, Now.AddHours(-25));
            Add("l2", 5, Now.AddHours(-24), Now.AddHours(-25));
            Add("l3", 2, null, Now.AddHours(-2));
            Add("l4", 5, Now.AddMinutes(1), Now.AddHours(-25));
            await db.SaveChangesAsync(Ct);

            void Add(string name, int count, DateTimeOffset? lockedUntil, DateTimeOffset updatedAt) =>
                db.LoginLockouts.Add(new LoginLockout
                {
                    Email = $"{name}-{prefix}@learnops.test",
                    Ip = "10.30.0.1",
                    FailedCount = count,
                    LockedUntil = lockedUntil,
                    UpdatedAt = updatedAt,
                });
        }

        for (var run = 0; run < 2; run++)
        {
            Assert.True(await RunJobAsync());
            await using var db = database.CreateContext();
            var left = await db.LoginLockouts.Select(l => l.Email).ToListAsync(Ct);
            Assert.Equal(["l3", "l4"], left.Where(e => e.Contains(prefix, StringComparison.Ordinal)).Select(e => e[..2]).Order());
        }
    }

    [Fact]
    public async Task TC144_Email_da_xong_qua_32_ngay_bi_xoa_email_dang_cho_giu_nguyen()
    {
        var user = await AddUserAsync();
        var old = Now.AddDays(-33);
        await using (var db = database.CreateContext())
        {
            foreach (var status in Enum.GetValues<EmailStatus>())
            {
                AddEmail(status, old);
            }

            AddEmail(EmailStatus.Failed, Now.AddDays(-31));
            AddEmail(EmailStatus.Sent, Now.AddDays(-32));
            await db.SaveChangesAsync(Ct);

            void AddEmail(EmailStatus status, DateTimeOffset createdAt) =>
                db.EmailOutbox.Add(new OutboxEmail
                {
                    UserId = user,
                    ToEmail = "nguoi-nhan@learnops.test",
                    Kind = EmailKind.NewDevice,
                    Priority = 2,
                    Language = UiLanguage.Vi,
                    Status = status,
                    // Còn hạn: việc đánh dấu email quá hạn thuộc bước khác, không lẫn vào ca này.
                    ExpiresAt = Now.AddDays(1),
                    ScheduledFor = createdAt,
                    CreatedAt = createdAt,
                });
        }

        for (var run = 0; run < 2; run++)
        {
            Assert.True(await RunJobAsync());
            await using var db = database.CreateContext();
            var left = await db.EmailOutbox.Where(e => e.UserId == user).Select(e => e.Status).ToListAsync(Ct);
            Assert.Equal(
                [EmailStatus.Queued, EmailStatus.Sending, EmailStatus.Sent, EmailStatus.Failed, EmailStatus.Deferred], left.Order());
        }
    }

    [Fact]
    public async Task Phien_BFF_im_qua_30_ngay_bi_xoa()
    {
        var gone = await AddBffSessionAsync(Now.AddDays(-31));
        var kept = await AddBffSessionAsync(Now.AddDays(-29));

        Assert.True(await RunJobAsync());

        await using var conn = new NpgsqlConnection(database.For("learnops_bff"));
        await conn.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand("SELECT id FROM bff.sessions WHERE id = ANY(@ids)", conn);
        cmd.Parameters.AddWithValue("ids", new[] { gone, kept });
        await using var reader = await cmd.ExecuteReaderAsync(Ct);
        Assert.True(await reader.ReadAsync(Ct));
        Assert.Equal(kept, reader.GetGuid(0));
        Assert.False(await reader.ReadAsync(Ct));
    }

    [Fact]
    public async Task Dau_vet_hoan_tac_giu_trong_han_va_xoa_trang_khi_qua_han()
    {
        // Hạn hoàn tác 15 giây cộng 1 phút chừa cho request đang chờ khóa.
        var user = await AddUserAsync();
        var inWindow = Now.AddSeconds(-74);
        var closed = Now.AddSeconds(-76);
        var tree = await AddRoadmapAsync(user, deletedAt: null);
        Guid keptNote, clearedNote, hardDeletedNote, keptLog, clearedLog, keptItem, clearedItem, weekGoneItem;
        await using (var db = database.CreateContext())
        {
            keptNote = AddNote(db, user, null, tree.Item, inWindow);
            clearedNote = AddNote(db, user, null, tree.Item, closed);
            hardDeletedNote = AddNote(db, user, null, prevItem: null, inWindow);
            keptLog = AddErrorLog(db, user, null, tree.Item, inWindow);
            clearedLog = AddErrorLog(db, user, null, tree.Item, closed);
            keptItem = AddMovedItem(inWindow, tree.Week);
            clearedItem = AddMovedItem(closed, tree.Week);
            weekGoneItem = AddMovedItem(inWindow, prevWeek: null);
            await db.SaveChangesAsync(Ct);

            Guid AddMovedItem(DateTimeOffset movedAt, Guid? prevWeek)
            {
                var item = NewItem(user, tree.Roadmap, tree.Week, movedAt);
                item.MovedBatchId = Guid.NewGuid();
                item.PrevWeekId = prevWeek;
                item.PrevPosition = 4;
                item.RowVersion = 7;
                db.Items.Add(item);
                return item.Id;
            }
        }

        Assert.True(await RunJobAsync());

        await using var check = database.CreateContext();
        var notes = await check.Notes.Where(n => n.UserId == user).ToDictionaryAsync(n => n.Id, Ct);
        Assert.Equal((tree.Item, inWindow), (notes[keptNote].PrevItemId, notes[keptNote].UnlinkedAt));
        Assert.NotNull(notes[keptNote].UnlinkedBatchId);
        foreach (var note in new[] { notes[clearedNote], notes[hardDeletedNote] })
        {
            Assert.Equal((null, null, null), (note.PrevItemId, note.UnlinkedBatchId, note.UnlinkedAt));
            Assert.Equal((3, Now.AddDays(-50)), (note.RowVersion, note.UpdatedAt));
        }

        var logs = await check.ErrorLogs.Where(e => e.UserId == user).ToDictionaryAsync(e => e.Id, Ct);
        Assert.Equal((tree.Item, inWindow), (logs[keptLog].PrevItemId, logs[keptLog].UnlinkedAt));
        var cleared = logs[clearedLog];
        Assert.Equal((null, null, null), (cleared.PrevItemId, cleared.UnlinkedBatchId, cleared.UnlinkedAt));
        Assert.Equal((3, Now.AddDays(-50)), (cleared.RowVersion, cleared.UpdatedAt));

        var items = await check.Items.Where(i => i.UserId == user).ToDictionaryAsync(i => i.Id, Ct);
        Assert.Equal((tree.Week, 4), (items[keptItem].PrevWeekId, items[keptItem].PrevPosition));
        Assert.NotNull(items[keptItem].MovedBatchId);
        foreach (var (moved, updatedAt) in new[] { (items[clearedItem], closed), (items[weekGoneItem], inWindow) })
        {
            Assert.Equal((null, null, null), (moved.MovedBatchId, moved.PrevWeekId, moved.PrevPosition));
            Assert.Equal((7, updatedAt), (moved.RowVersion, moved.UpdatedAt));
        }
    }

    [Fact]
    public async Task Dong_dang_bi_khoa_thi_bo_qua_khong_cho_lan_sau_don_tiep()
    {
        var user = await AddUserAsync();
        Guid note, session;
        await using (var db = database.CreateContext())
        {
            note = AddNote(db, user, null, prevItem: null, Now.AddDays(-1));
            session = AddSession(db, user, "bị khóa", revokedAt: Now.AddDays(-31));
            await db.SaveChangesAsync(Ct);
        }

        await using (var conn = new NpgsqlConnection(database.For("learnops_api")))
        {
            await conn.OpenAsync(Ct);
            await using var tx = await conn.BeginTransactionAsync(Ct);
            await using var cmd = new NpgsqlCommand(
                "SELECT 1 FROM notes n, sessions s WHERE n.id = @n AND s.id = @s FOR UPDATE", conn, tx);
            cmd.Parameters.AddWithValue("n", note);
            cmd.Parameters.AddWithValue("s", session);
            Assert.Equal(1, await cmd.ExecuteScalarAsync(Ct));

            Assert.True(await RunJobAsync().WaitAsync(TimeSpan.FromSeconds(20), Ct));
            await using var db = database.CreateContext();
            Assert.NotNull((await db.Notes.AsNoTracking().SingleAsync(n => n.Id == note, Ct)).UnlinkedBatchId);
            Assert.True(await db.Sessions.AnyAsync(s => s.Id == session, Ct));
        }

        Assert.True(await RunJobAsync());
        await using var check = database.CreateContext();
        Assert.Null((await check.Notes.SingleAsync(n => n.Id == note, Ct)).UnlinkedBatchId);
        Assert.False(await check.Sessions.AnyAsync(s => s.Id == session, Ct));
    }

    [Fact]
    public async Task Mot_buoc_va_mot_dong_loi_thi_van_don_phan_con_lai_va_bao_that_bai()
    {
        var user = await AddUserAsync();
        var note = await AddNoteAsync(user, Now.AddDays(-31), title: "TieuDeBiMat");
        await AddTagAsync(user, "tagbimat", errorLog: null);
        var logs = new LogCollector();

        var succeeded = await RunJobAsync(builder =>
        {
            builder.Services.AddScoped<ICleanupStep, BrokenStep>();
            builder.Services.AddScoped<ITrashSource, BrokenTrashSource>();
            builder.Logging.AddProvider(logs);
        });

        Assert.False(succeeded);
        await using var db = database.CreateContext();
        Assert.False(await db.Notes.IgnoreQueryFilters().AnyAsync(n => n.Id == note, Ct));
        Assert.Empty(await GetTagsAsync(user));
        Assert.Contains(logs.Lines, l => l.Contains("Dọn bước hỏng lỗi", StringComparison.Ordinal));
        Assert.Contains(logs.Lines, l => l.Contains("Không xóa được một dòng Item quá hạn", StringComparison.Ordinal));
        Assert.Contains(logs.Lines, l => l.Contains("Dọn tag mồ côi: 1 dòng", StringComparison.Ordinal));
        LogCollector.AssertDoesNotContain(
            logs.Lines, StringComparison.OrdinalIgnoreCase, "TieuDeBiMat", "tagbimat", user.ToString(), user.ToString("N"), "@learnops.test", "Password");
    }

    [Fact]
    public void Thieu_chuoi_ket_noi_cua_job_thi_khong_chay()
    {
        var error = Assert.Throws<InvalidOperationException>(() => JobHost.Build([], builder =>
            builder.Configuration.AddInMemoryCollection([new("ConnectionStrings:Job", " ")])));
        Assert.Contains("ConnectionStrings__Job", error.Message, StringComparison.Ordinal);
    }

    private async Task WaitUntilBlockedByAsync(int blockerPid, Task job)
    {
        await using var conn = new NpgsqlConnection(database.For("learnops_job"));
        await conn.OpenAsync(Ct);
        for (var attempt = 0; attempt < 1000; attempt++)
        {
            await using var cmd = new NpgsqlCommand(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND @pid = ANY(pg_blocking_pids(pid)))", conn);
            cmd.Parameters.AddWithValue("pid", blockerPid);
            if (await cmd.ExecuteScalarAsync(Ct) is true)
            {
                return;
            }

            Assert.False(job.IsCompleted, "Job xong mà không chờ khóa.");
            await Task.Delay(10, Ct);
        }

        Assert.Fail("Không thấy job chờ khóa.");
    }

    private IHost BuildJob(Action<HostApplicationBuilder>? configure = null) =>
        JobHost.Build([], builder =>
        {
            builder.Configuration.AddInMemoryCollection(JobSettings.For(database.For("learnops_job")));
            builder.Services.AddSingleton<TimeProvider>(new FakeTimeProvider(Now));
            configure?.Invoke(builder);
        });

    private async Task<bool> RunJobAsync(Action<HostApplicationBuilder>? configure = null)
    {
        using var host = BuildJob(configure);
        return await host.Services.GetRequiredService<CleanupRunner>().RunAsync(Ct) is [];
    }

    private async Task<Guid> AddUserAsync()
    {
        await using var db = database.CreateContext();
        var id = Guid.CreateVersion7();
        db.Users.Add(new User
        {
            Id = id,
            Email = $"{id:N}@learnops.test",
            EmailVerifiedAt = Now,
            DisplayName = "Lộc",
            SecurityStamp = "stamp",
            CreatedAt = Now,
            UpdatedAt = Now,
        });
        await db.SaveChangesAsync(Ct);
        return id;
    }

    private async Task<Guid> AddNoteAsync(Guid user, DateTimeOffset? deletedAt, string title = "Ghi chú")
    {
        await using var db = database.CreateContext();
        var id = AddNote(db, user, deletedAt, title: title);
        await db.SaveChangesAsync(Ct);
        return id;
    }

    private static Guid AddNote(
        LearnOpsDbContext db, Guid user, DateTimeOffset? deletedAt, Guid? prevItem = null, DateTimeOffset? unlinkedAt = null, string title = "Ghi chú")
    {
        var note = new Note
        {
            UserId = user,
            Title = title,
            RowVersion = 3,
            DeletedAt = deletedAt,
            DeletedBatchId = deletedAt is null ? null : Guid.NewGuid(),
            PrevItemId = prevItem,
            UnlinkedAt = unlinkedAt,
            UnlinkedBatchId = unlinkedAt is null ? null : Guid.NewGuid(),
            CreatedAt = Now.AddDays(-50),
            UpdatedAt = Now.AddDays(-50),
        };
        db.Notes.Add(note);
        return note.Id;
    }

    private async Task<Guid> AddErrorLogAsync(Guid user, DateTimeOffset? deletedAt)
    {
        await using var db = database.CreateContext();
        var id = AddErrorLog(db, user, deletedAt);
        await db.SaveChangesAsync(Ct);
        return id;
    }

    private static Guid AddErrorLog(
        LearnOpsDbContext db, Guid user, DateTimeOffset? deletedAt, Guid? prevItem = null, DateTimeOffset? unlinkedAt = null)
    {
        var errorLog = new ErrorLog
        {
            UserId = user,
            Symptom = "Lỗi",
            RowVersion = 3,
            DeletedAt = deletedAt,
            DeletedBatchId = deletedAt is null ? null : Guid.NewGuid(),
            PrevItemId = prevItem,
            UnlinkedAt = unlinkedAt,
            UnlinkedBatchId = unlinkedAt is null ? null : Guid.NewGuid(),
            CreatedAt = Now.AddDays(-50),
            UpdatedAt = Now.AddDays(-50),
        };
        db.ErrorLogs.Add(errorLog);
        return errorLog.Id;
    }

    private async Task<Guid> AddTagAsync(Guid user, string name, Guid? errorLog)
    {
        await using var db = database.CreateContext();
        var tag = new Tag { UserId = user, Name = name, CreatedAt = Now };
        db.Tags.Add(tag);
        if (errorLog is { } id)
        {
            db.Add(new ErrorLogTag { ErrorLogId = id, TagId = tag.Id });
        }

        await db.SaveChangesAsync(Ct);
        return tag.Id;
    }

    private async Task<List<string>> GetTagsAsync(Guid user)
    {
        await using var db = database.CreateContext();
        return await db.Tags.Where(t => t.UserId == user).OrderBy(t => t.Name).Select(t => t.Name).ToListAsync(Ct);
    }

    /// <summary>Lộ trình một tuần một mục. Xóa cha thì con mang cùng lô, giống API.</summary>
    private async Task<(Guid Roadmap, Guid Week, Guid Item)> AddRoadmapAsync(
        Guid user, DateTimeOffset? deletedAt, DateTimeOffset? weekDeletedAt = null, DateTimeOffset? itemDeletedAt = null)
    {
        await using var db = database.CreateContext();
        var batch = Guid.NewGuid();
        var weekDeleted = deletedAt ?? weekDeletedAt;
        var itemDeleted = weekDeleted ?? itemDeletedAt;
        var roadmap = new Roadmap
        {
            UserId = user,
            Title = "Lộ trình",
            DeletedAt = deletedAt,
            DeletedBatchId = deletedAt is null ? null : batch,
            CreatedAt = Now.AddDays(-50),
            UpdatedAt = Now.AddDays(-50),
        };
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);
        var week = new Week
        {
            UserId = user,
            RoadmapId = roadmap.Id,
            Position = 1,
            DeletedAt = weekDeleted,
            DeletedBatchId = weekDeleted is null ? null : batch,
            CreatedAt = Now.AddDays(-50),
            UpdatedAt = Now.AddDays(-50),
        };
        db.Weeks.Add(week);
        await db.SaveChangesAsync(Ct);
        var item = NewItem(user, roadmap.Id, week.Id, Now.AddDays(-50));
        item.DeletedAt = itemDeleted;
        item.DeletedBatchId = itemDeleted is null ? null : batch;
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        return (roadmap.Id, week.Id, item.Id);
    }

    private static Item NewItem(Guid user, Guid roadmap, Guid week, DateTimeOffset updatedAt) => new()
    {
        UserId = user,
        RoadmapId = roadmap,
        WeekId = week,
        Position = 1,
        Title = "Mục",
        CreatedAt = Now.AddDays(-50),
        UpdatedAt = updatedAt,
    };

    // Nhãn nằm trong hash để thông báo lỗi của test đọc được ngay dòng nào sai.
    private static byte[] Hash(Guid user, string label) => [.. user.ToByteArray(), .. System.Text.Encoding.UTF8.GetBytes(label)];

    private static string Label(byte[] hash) => System.Text.Encoding.UTF8.GetString(hash.AsSpan(16));

    private static void AddToken(
        LearnOpsDbContext db, Guid user, string label, DateTimeOffset expiresAt, DateTimeOffset? usedAt = null) =>
        db.OneTimeTokens.Add(new OneTimeToken
        {
            UserId = user,
            Purpose = OneTimeTokenPurpose.ResetPassword,
            TokenHash = Hash(user, label),
            ExpiresAt = expiresAt,
            UsedAt = usedAt,
            CreatedAt = Now.AddDays(-2),
        });

    private static void AddSignup(
        LearnOpsDbContext db, Guid user, string label, DateTimeOffset expiresAt, DateTimeOffset? usedAt = null) =>
        db.SignupRequests.Add(new SignupRequest
        {
            Email = $"{user:N}@learnops.test",
            TokenHash = Hash(user, label),
            CodeHash = [1],
            CodeExpiresAt = expiresAt,
            ExpiresAt = expiresAt,
            UsedAt = usedAt,
            Language = UiLanguage.Vi,
            CreatedAt = Now.AddDays(-2),
        });

    private static Guid AddSession(
        LearnOpsDbContext db,
        Guid user,
        string label,
        DateTimeOffset? revokedAt = null,
        DateTimeOffset? absolute = null,
        DateTimeOffset? lastSeen = null)
    {
        var session = new Session
        {
            UserId = user,
            UserAgent = label,
            Ip = IPAddress.Loopback,
            AuthTime = Now.AddDays(-60),
            LastSeenAt = lastSeen ?? Now.AddMinutes(-1),
            AbsoluteExpiresAt = absolute ?? Now.AddDays(30),
            RevokedAt = revokedAt,
            RevokeReason = revokedAt is null ? null : SessionRevokeReason.Logout,
            CreatedAt = Now.AddDays(-60),
        };
        db.Sessions.Add(session);
        db.RefreshTokens.Add(new RefreshToken
        {
            SessionId = session.Id,
            TokenHash = session.Id.ToByteArray(),
            ExpiresAt = Now + JwtOptions.RefreshTokenLifetime,
            CreatedAt = Now,
        });
        return session.Id;
    }

    private async Task<Guid> AddBffSessionAsync(DateTimeOffset lastSeenAt)
    {
        var id = Guid.NewGuid();
        await using var conn = new NpgsqlConnection(database.For("learnops_bff"));
        await conn.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand(
            """
            INSERT INTO bff.sessions (id, cookie_hash, api_session_id, access_token_enc, access_expires_at, refresh_token_enc, created_at, last_seen_at)
            VALUES (@id, @hash, @id, '\x00', @seen, '\x00', @seen, @seen)
            """,
            conn);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("hash", id.ToByteArray());
        cmd.Parameters.AddWithValue("seen", lastSeenAt);
        await cmd.ExecuteNonQueryAsync(Ct);
        return id;
    }

    private sealed class BrokenStep : ICleanupStep
    {
        public string Name => "bước hỏng";

        public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("hỏng có chủ ý");
    }

    private sealed class BrokenTrashSource : ITrashSource
    {
        public bool Handles(ActivityEntityType type) => false;

        public Task<IReadOnlyList<ExpiredTrash>> ListExpiredAsync(DateTimeOffset deletedBefore, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<ExpiredTrash>>([new(Guid.NewGuid(), ActivityEntityType.Item, Guid.NewGuid())]);

        public Task<TrashResult> PurgeAsync(
            Guid userId, ActivityEntityType type, Guid id, DateTimeOffset? deletedBefore = null, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("hỏng có chủ ý");

        public Task<IReadOnlyList<TrashEntry>> ListAsync(
            Guid userId, ActivityEntityType? type, int take, UpdatedAtCursor? cursor, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<TrashBatch?> FindBatchAsync(Guid userId, Guid batchId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<TrashResult> UndoAsync(
            Guid userId, TrashBatch batch, int? deletedStructureVersion, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<TrashResult> RestoreAsync(
            Guid userId, ActivityEntityType type, Guid id, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    public sealed class JobDatabase(DatabaseFixture shared) : IAsyncLifetime
    {
        private string _api = "";

        public async ValueTask InitializeAsync() => _api = await shared.CreateSeparateDatabaseAsync();

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;

        public string For(string role) => new NpgsqlConnectionStringBuilder(_api) { Username = role }.ConnectionString;

        public LearnOpsDbContext CreateContext() => DatabaseFixture.CreateContext(_api);
    }
}
