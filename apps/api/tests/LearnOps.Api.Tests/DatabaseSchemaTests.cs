using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace LearnOps.Api.Tests;

// Những điều DB phải tự giữ dù code có lỗi (docs/erd.dbml, docs/erd-kiem-them.sql).
public sealed partial class DatabaseSchemaTests(DatabaseFixture database)
{
    private static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Model_khop_voi_migration()
    {
        await using var db = database.CreateContext();

        Assert.False(db.Database.HasPendingModelChanges());
    }

    [Fact]
    public void Thieu_chuoi_ket_noi_thi_khong_khoi_dong()
    {
        var error = Assert.Throws<InvalidOperationException>(() => new ServiceCollection().AddDatabase(new ConfigurationManager()));

        Assert.Contains("ConnectionStrings__Api", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Email_khong_phan_biet_hoa_thuong_va_khong_trung()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        var upper = user.Email.ToUpperInvariant();

        Assert.Equal(user.Id, (await db.Users.SingleAsync(x => x.Email == upper, Ct)).Id);

        db.Users.Add(new User { Email = upper, EmailVerifiedAt = Now, DisplayName = "Lộc", SecurityStamp = "s", CreatedAt = Now, UpdatedAt = Now });
        await AssertRejectedAsync(db, PostgresErrorCodes.UniqueViolation);
    }

    [Fact]
    public async Task Gia_tri_mac_dinh_cua_tai_khoan_moi()
    {
        var created = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();

        var user = await db.Users.AsNoTracking().SingleAsync(x => x.Id == created.Id, Ct);

        Assert.Equal(AccountStatus.Active, user.Status);
        Assert.Equal(Common.UiLanguage.Vi, user.UiLanguage);
        Assert.Equal(UiTheme.System, user.UiTheme);
        Assert.Equal((short)1, user.DailyGoal);
        Assert.True(user.AiEnabled);
    }

    [Fact]
    public async Task TC247_Rang_buoc_daily_goal_tu_choi_0_va_4()
    {
        var user = await database.AddUserAsync(Ct);

        foreach (var bad in new short[] { 0, 4 })
        {
            await using var db = database.CreateContext();
            var entity = await db.Users.SingleAsync(x => x.Id == user.Id, Ct);
            entity.DailyGoal = bad;
            await AssertRejectedAsync(db, PostgresErrorCodes.CheckViolation);
        }
    }

    [Fact]
    public async Task Tuan_va_muc_hoc_khong_the_lech_chu_so_huu()
    {
        var (roadmap, week) = await AddRoadmapAsync();
        var stranger = await database.AddUserAsync(Ct);

        await using (var db = database.CreateContext())
        {
            db.Weeks.Add(NewWeek(roadmap.Id, stranger.Id));
            await AssertRejectedAsync(db, PostgresErrorCodes.ForeignKeyViolation);
        }

        await using (var db = database.CreateContext())
        {
            db.Items.Add(NewItem(week, stranger.Id));
            await AssertRejectedAsync(db, PostgresErrorCodes.ForeignKeyViolation);
        }
    }

    [Fact]
    public async Task Tuan_truoc_do_phai_cung_lo_trinh()
    {
        var (_, week) = await AddRoadmapAsync();
        var (_, otherWeek) = await AddRoadmapAsync();
        await using var db = database.CreateContext();

        db.Items.Add(NewItem(week, week.UserId, prevWeekId: otherWeek.Id));

        await AssertRejectedAsync(db, PostgresErrorCodes.ForeignKeyViolation);
    }

    [Fact]
    public async Task Xoa_cung_tuan_cu_chi_xoa_trang_lien_ket_va_giu_muc_hoc()
    {
        var (roadmap, week) = await AddRoadmapAsync();
        await using var db = database.CreateContext();
        var oldWeek = NewWeek(roadmap.Id, roadmap.UserId);
        var item = NewItem(week, week.UserId, prevWeekId: oldWeek.Id);
        db.AddRange(oldWeek, item);
        await db.SaveChangesAsync(Ct);

        await db.Weeks.Where(x => x.Id == oldWeek.Id).ExecuteDeleteAsync(Ct);

        var saved = await db.Items.AsNoTracking().SingleAsync(x => x.Id == item.Id, Ct);
        Assert.Null(saved.PrevWeekId);
        Assert.Equal(roadmap.Id, saved.RoadmapId);
    }

    [Fact]
    public async Task Xoa_cung_tai_khoan_xoa_sach_du_lieu_nhung_giu_email_da_gui()
    {
        var (roadmap, week) = await AddRoadmapAsync();
        var userId = roadmap.UserId;
        await using var db = database.CreateContext();
        var item = NewItem(week, userId);
        var log = new ErrorLog { UserId = userId, ItemId = item.Id, Symptom = "x", CreatedAt = Now, UpdatedAt = Now };
        var tag = new Tag { UserId = userId, Name = "docker", CreatedAt = Now };
        var email = NewEmail(userId);
        db.AddRange(item, log, tag, email, NewNote(userId, "Ghi chú", "x"));
        db.Add(new ErrorLogTag { ErrorLogId = log.Id, TagId = tag.Id });
        db.Add(new ActivityLog { UserId = userId, EntityType = ActivityEntityType.ErrorLog, EntityId = log.Id, Action = ActivityAction.Created, OccurredAt = Now });
        await db.SaveChangesAsync(Ct);

        await db.Users.Where(x => x.Id == userId).ExecuteDeleteAsync(Ct);

        Assert.False(await db.Roadmaps.IgnoreQueryFilters().AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.Weeks.IgnoreQueryFilters().AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.Items.IgnoreQueryFilters().AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.ErrorLogs.IgnoreQueryFilters().AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.Notes.IgnoreQueryFilters().AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.Tags.AnyAsync(x => x.UserId == userId, Ct));
        Assert.False(await db.ErrorLogTags.AnyAsync(x => x.TagId == tag.Id, Ct));
        Assert.False(await db.ActivityLogs.AnyAsync(x => x.UserId == userId, Ct));
        Assert.Null((await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == email.Id, Ct)).UserId);
    }

    [Theory]
    [InlineData("ghi chu docker")]
    [InlineData("GHI CHÚ")]
    [InlineData("noi dung")]
    public async Task Tim_ghi_chu_khong_can_dau(string words)
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        db.Notes.AddRange(NewNote(user.Id, "Ghi chú Docker", "nội dung"), NewNote(user.Id, null, "khác hẳn"));
        await db.SaveChangesAsync(Ct);

        var found = await db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM notes WHERE user_id = {user.Id} AND search_vector @@ plainto_tsquery('simple', immutable_unaccent({words}))")
            .ToListAsync(Ct);

        Assert.Single(found);
    }

    [Fact]
    public async Task Ban_ghi_trong_thung_rac_khong_hien_ra_neu_khong_hoi_ro()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        var note = NewNote(user.Id, "x", "y");
        note.DeletedAt = Now;
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);

        Assert.False(await db.Notes.AnyAsync(x => x.Id == note.Id, Ct));
        Assert.True(await db.Notes.IgnoreQueryFilters().AnyAsync(x => x.Id == note.Id, Ct));
    }

    [Fact]
    public async Task Hai_noi_cung_sua_mot_ghi_chu_thi_noi_sau_bi_tu_choi()
    {
        var user = await database.AddUserAsync(Ct);
        var note = NewNote(user.Id, "x", "gốc");
        await using var first = database.CreateContext();
        await using var second = database.CreateContext();
        first.Notes.Add(note);
        await first.SaveChangesAsync(Ct);
        var stale = await second.Notes.SingleAsync(x => x.Id == note.Id, Ct);

        note.ContentMd = "bản 1";
        note.RowVersion++;
        await first.SaveChangesAsync(Ct);
        stale.ContentMd = "bản 2";
        stale.RowVersion++;

        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync(Ct));
    }

    [Fact]
    public async Task Enum_luu_dung_chu_nhu_ERD()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        var session = new Session
        {
            UserId = user.Id,
            AuthTime = Now,
            LastSeenAt = Now,
            AbsoluteExpiresAt = Now.AddDays(90),
            RevokedAt = Now,
            RevokeReason = SessionRevokeReason.TokenReuse,
            CreatedAt = Now,
        };
        db.Sessions.Add(session);
        await db.SaveChangesAsync(Ct);

        var text = await db.Database.SqlQuery<string>($"SELECT revoke_reason AS \"Value\" FROM sessions WHERE id = {session.Id}").SingleAsync(Ct);

        Assert.Equal("token_reuse", text);
        Assert.Equal(SessionRevokeReason.TokenReuse, (await db.Sessions.AsNoTracking().SingleAsync(x => x.Id == session.Id, Ct)).RevokeReason);
    }

    [Fact]
    public async Task Khoa_dang_nhap_tinh_theo_email_va_ip()
    {
        var email = $"{Guid.NewGuid():N}@learnops.test";
        await using var db = database.CreateContext();
        db.LoginLockouts.AddRange(
            new LoginLockout { Email = email, Ip = "203.0.113.7", UpdatedAt = Now },
            new LoginLockout { Email = email, Ip = "2001:db8::", UpdatedAt = Now });
        await db.SaveChangesAsync(Ct);

        Assert.Equal(1, await db.LoginLockouts.CountAsync(x => x.Email == email && x.Ip == "2001:db8::", Ct));
    }

    [Fact]
    public async Task Migration_display_name_dien_phan_truoc_a_cong_cat_50_va_khong_de_mac_dinh()
    {
        const string previousMigration = "20261226065442_PurgeRoadmapHistoryFunction";
        var dbName = $"mig_{Guid.NewGuid():N}";
        var ownerTempConn = new NpgsqlConnectionStringBuilder(database.OwnerConnectionString)
        {
            Database = dbName,
            Pooling = false,
        }.ConnectionString;

        await using (var admin = new NpgsqlConnection(database.OwnerConnectionString))
        {
            await admin.OpenAsync(Ct);
            await using var createCmd = new NpgsqlCommand($"CREATE DATABASE {dbName}", admin);
            await createCmd.ExecuteNonQueryAsync(Ct);
        }

        try
        {
            var rolesSql = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "roles.sql"), Ct);
            await using (var conn = new NpgsqlConnection(ownerTempConn))
            {
                await conn.OpenAsync(Ct);
                await using var rolesCmd = new NpgsqlCommand(rolesSql, conn);
                await rolesCmd.ExecuteNonQueryAsync(Ct);
            }

            await using var db = DatabaseFixture.CreateContext(ownerTempConn);
            var migrator = db.GetService<IMigrator>();
            await migrator.MigrateAsync(previousMigration, Ct);

            var shortId = Guid.CreateVersion7();
            var longId = Guid.CreateVersion7();
            var longPrefix = new string('a', 60);
            var longEmail = $"{longPrefix}@learnops.test";

            await using (var conn = new NpgsqlConnection(ownerTempConn))
            {
                await conn.OpenAsync(Ct);
                await using var insertCmd = new NpgsqlCommand("""
                    INSERT INTO users (id, email, email_verified_at, security_stamp, ui_language, ui_theme, ai_enabled, status, created_at, updated_at)
                    VALUES
                        (@id1, 'loc.tran@learnops.test', @now, 's1', 'vi', 'system', true, 'active', @now, @now),
                        (@id2, @longEmail, @now, 's2', 'vi', 'system', true, 'active', @now, @now);
                    """, conn);
                insertCmd.Parameters.AddWithValue("id1", shortId);
                insertCmd.Parameters.AddWithValue("id2", longId);
                insertCmd.Parameters.AddWithValue("longEmail", longEmail);
                insertCmd.Parameters.AddWithValue("now", Now);
                await insertCmd.ExecuteNonQueryAsync(Ct);
            }

            await migrator.MigrateAsync(null, Ct);

            await using (var conn = new NpgsqlConnection(ownerTempConn))
            {
                await conn.OpenAsync(Ct);

                await using (var readCmd = new NpgsqlCommand("SELECT id, display_name FROM users WHERE id = ANY(@ids)", conn))
                {
                    readCmd.Parameters.AddWithValue("ids", new[] { shortId, longId });
                    var rows = new Dictionary<Guid, string>();
                    await using var reader = await readCmd.ExecuteReaderAsync(Ct);
                    while (await reader.ReadAsync(Ct))
                    {
                        rows[reader.GetGuid(0)] = reader.GetString(1);
                    }

                    Assert.Equal("loc.tran", rows[shortId]);
                    Assert.Equal(longPrefix[..50], rows[longId]);
                    Assert.Equal(50, rows[longId].Length);
                }

                await using (var colCmd = new NpgsqlCommand("""
                    SELECT data_type, character_maximum_length, is_nullable, column_default
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'display_name'
                    """, conn))
                {
                    await using var reader = await colCmd.ExecuteReaderAsync(Ct);
                    Assert.True(await reader.ReadAsync(Ct));
                    Assert.Equal("character varying", reader.GetString(0));
                    Assert.Equal(50, reader.GetInt32(1));
                    Assert.Equal("NO", reader.GetString(2));
                    Assert.True(reader.IsDBNull(3));
                }
            }

            // Down chỉ bỏ cột.
            await migrator.MigrateAsync(previousMigration, Ct);

            await using (var conn = new NpgsqlConnection(ownerTempConn))
            {
                await conn.OpenAsync(Ct);
                await using var checkCmd = new NpgsqlCommand("""
                    SELECT COUNT(*)
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'display_name'
                    """, conn);
                Assert.Equal(0L, await checkCmd.ExecuteScalarAsync(Ct));
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(ownerTempConn);
            await using var admin = new NpgsqlConnection(database.OwnerConnectionString);
            await admin.OpenAsync(Ct);
            await using var dropCmd = new NpgsqlCommand($"DROP DATABASE IF EXISTS {dbName} WITH (FORCE)", admin);
            await dropCmd.ExecuteNonQueryAsync(Ct);
        }
    }

    [Fact]
    public async Task Moi_cot_cua_bang_dot_1_trong_ERD_deu_co_trong_DB()
    {
        var erdPath = Path.GetFullPath(Path.Combine(ProjectDirectory(), "..", "..", "..", "..", "docs", "erd.dbml"));
        Assert.True(File.Exists(erdPath), $"Không tìm thấy file ERD: {erdPath}");

        var expected = ReadPhase1ErdColumns(erdPath);
        Assert.NotEmpty(expected);
        Assert.Contains(("bff", "sessions", "cookie_hash"), expected);
        Assert.Contains(("public", "notes", "unlinked_at"), expected);
        Assert.Contains(("public", "error_logs", "unlinked_at"), expected);

        var actual = new HashSet<(string Schema, string Table, string Column)>();
        // Dùng user chủ vì learnops_api không có quyền trên schema bff nên information_schema sẽ ẩn bff.sessions.
        await using (var connection = new NpgsqlConnection(database.OwnerConnectionString))
        {
            await connection.OpenAsync(Ct);
            await using var command = new NpgsqlCommand("""
                SELECT table_schema, table_name, column_name
                FROM information_schema.columns
                WHERE table_schema IN ('public', 'bff')
                """, connection);
            await using var reader = await command.ExecuteReaderAsync(Ct);
            while (await reader.ReadAsync(Ct))
            {
                actual.Add((reader.GetString(0), reader.GetString(1), reader.GetString(2)));
            }
        }

        var missing = expected
            .Where(col => !actual.Contains(col))
            .Select(col => col.Schema == "public" ? $"{col.Table}.{col.Column}" : $"{col.Schema}.{col.Table}.{col.Column}")
            .ToList();

        Assert.True(missing.Count == 0, $"DB thiếu cột của bảng đợt 1 trong docs/erd.dbml: {string.Join(", ", missing)}");
    }

    [Fact]
    public async Task Hai_partial_index_hoan_tac_go_lien_ket_co_trong_DB()
    {
        var definitions = new List<string>();
        await using (var connection = new NpgsqlConnection(database.OwnerConnectionString))
        {
            await connection.OpenAsync(Ct);
            await using var command = new NpgsqlCommand("""
                SELECT indexdef
                FROM pg_indexes
                WHERE schemaname = 'public'
                  AND tablename IN ('notes', 'error_logs')
                  AND indexdef LIKE '%(unlinked_at)%'
                  AND indexdef LIKE '%WHERE (unlinked_batch_id IS NOT NULL)%'
                """, connection);
            await using var reader = await command.ExecuteReaderAsync(Ct);
            while (await reader.ReadAsync(Ct))
            {
                definitions.Add(reader.GetString(0));
            }
        }

        Assert.Equal(2, definitions.Count);
        Assert.Contains(definitions, def => def.Contains("ON public.notes", StringComparison.Ordinal));
        Assert.Contains(definitions, def => def.Contains("ON public.error_logs", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Xoa_cung_muc_hoc_chi_xoa_trang_prev_item_id_va_giu_ghi_chu_va_loi()
    {
        var (_, week) = await AddRoadmapAsync();
        var userId = week.UserId;
        var batchId = Guid.CreateVersion7();
        var unlinkedAt = new DateTimeOffset(2026, 12, 22, 8, 0, 0, TimeSpan.Zero);
        await using var db = database.CreateContext();
        var item = NewItem(week, userId);
        var note = NewNote(userId, "Ghi chú", "nội dung");
        note.PrevItemId = item.Id;
        note.UnlinkedBatchId = batchId;
        note.UnlinkedAt = unlinkedAt;
        var log = new ErrorLog
        {
            UserId = userId,
            Symptom = "lỗi",
            PrevItemId = item.Id,
            UnlinkedBatchId = batchId,
            UnlinkedAt = unlinkedAt,
            CreatedAt = Now,
            UpdatedAt = Now,
        };
        db.AddRange(item, note, log);
        await db.SaveChangesAsync(Ct);

        await db.Items.Where(x => x.Id == item.Id).ExecuteDeleteAsync(Ct);

        var savedNote = await db.Notes.AsNoTracking().SingleAsync(x => x.Id == note.Id, Ct);
        Assert.Null(savedNote.PrevItemId);
        Assert.Equal(batchId, savedNote.UnlinkedBatchId);
        Assert.Equal(unlinkedAt, savedNote.UnlinkedAt);

        var savedLog = await db.ErrorLogs.AsNoTracking().SingleAsync(x => x.Id == log.Id, Ct);
        Assert.Null(savedLog.PrevItemId);
        Assert.Equal(batchId, savedLog.UnlinkedBatchId);
        Assert.Equal(unlinkedAt, savedLog.UnlinkedAt);
    }

    [Fact]
    public async Task Prev_item_id_tro_toi_muc_khong_ton_tai_bi_tu_choi()
    {
        var user = await database.AddUserAsync(Ct);
        var missingItemId = Guid.CreateVersion7();

        await using (var db = database.CreateContext())
        {
            var note = NewNote(user.Id, "Ghi chú", "nội dung");
            note.PrevItemId = missingItemId;
            db.Notes.Add(note);
            await AssertRejectedAsync(db, PostgresErrorCodes.ForeignKeyViolation);
        }

        await using (var db = database.CreateContext())
        {
            db.ErrorLogs.Add(new ErrorLog
            {
                UserId = user.Id,
                Symptom = "lỗi",
                PrevItemId = missingItemId,
                CreatedAt = Now,
                UpdatedAt = Now,
            });
            await AssertRejectedAsync(db, PostgresErrorCodes.ForeignKeyViolation);
        }
    }

    private static List<(string Schema, string Table, string Column)> ReadPhase1ErdColumns(string erdPath)
    {
        var result = new List<(string Schema, string Table, string Column)>();
        string? currentSchema = null;
        string? currentTable = null;
        string? tableNote = null;
        var currentColumns = new List<string>();
        var depth = 0;

        foreach (var rawLine in File.ReadLines(erdPath))
        {
            var line = rawLine.Trim();
            if (currentTable is null)
            {
                var tableMatch = ErdTableHeader().Match(line);
                if (tableMatch.Success)
                {
                    var fullName = tableMatch.Groups["table"].Value;
                    var dot = fullName.IndexOf('.');
                    currentSchema = dot >= 0 ? fullName[..dot] : "public";
                    currentTable = dot >= 0 ? fullName[(dot + 1)..] : fullName;
                    tableNote = null;
                    currentColumns.Clear();
                    depth = 1;
                }

                continue;
            }

            if (depth == 1 && !line.StartsWith("//", StringComparison.Ordinal))
            {
                var noteMatch = ErdTableNote().Match(line);
                if (noteMatch.Success)
                {
                    tableNote = noteMatch.Groups["note"].Value;
                }
                else if (line.Length > 0 && line != "}" && !line.StartsWith("indexes", StringComparison.Ordinal))
                {
                    var colMatch = ErdColumnLine().Match(line);
                    if (colMatch.Success && !ErdLaterPhaseNote().IsMatch(line))
                    {
                        currentColumns.Add(colMatch.Groups["col"].Value);
                    }
                }
            }

            foreach (var ch in line)
            {
                if (ch == '{')
                {
                    depth++;
                }
                else if (ch == '}')
                {
                    depth--;
                }
            }

            if (depth == 0)
            {
                if (tableNote is not null && tableNote.StartsWith("Đợt 1", StringComparison.Ordinal))
                {
                    foreach (var column in currentColumns)
                    {
                        result.Add((currentSchema!, currentTable, column));
                    }
                }

                currentSchema = null;
                currentTable = null;
                tableNote = null;
                currentColumns.Clear();
            }
        }

        return result;
    }

    private static string ProjectDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    [GeneratedRegex(@"^Table\s+(?<table>[a-z_]+(?:\.[a-z_]+)?)\s*\{$")]
    private static partial Regex ErdTableHeader();

    [GeneratedRegex(@"^Note:\s*['""](?<note>.*)['""]$")]
    private static partial Regex ErdTableNote();

    [GeneratedRegex(@"^(?<col>[a-z][a-z0-9_]*)\s+\S+")]
    private static partial Regex ErdColumnLine();

    [GeneratedRegex(@"note:\s*['""][^'""]*Đợt\s*[23]")]
    private static partial Regex ErdLaterPhaseNote();

    private static async Task AssertRejectedAsync(LearnOpsDbContext db, string sqlState)
    {
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Ct));
        Assert.Equal(sqlState, Assert.IsType<PostgresException>(error.InnerException).SqlState);
    }

    private async Task<(Roadmap Roadmap, Week Week)> AddRoadmapAsync()
    {
        var user = await database.AddUserAsync(Ct);
        var roadmap = new Roadmap { UserId = user.Id, Title = "Lộ trình", CreatedAt = Now, UpdatedAt = Now };
        var week = NewWeek(roadmap.Id, user.Id);
        await using var db = database.CreateContext();
        db.AddRange(roadmap, week);
        await db.SaveChangesAsync(Ct);
        return (roadmap, week);
    }

    private static Week NewWeek(Guid roadmapId, Guid userId) =>
        new() { RoadmapId = roadmapId, UserId = userId, Position = 1, CreatedAt = Now, UpdatedAt = Now };

    private static Item NewItem(Week week, Guid userId, Guid? prevWeekId = null) => new()
    {
        WeekId = week.Id,
        RoadmapId = week.RoadmapId,
        UserId = userId,
        Position = 1,
        Title = "Mục học",
        PrevWeekId = prevWeekId,
        CreatedAt = Now,
        UpdatedAt = Now,
    };

    private static Note NewNote(Guid userId, string? title, string content) =>
        new() { UserId = userId, Title = title, ContentMd = content, CreatedAt = Now, UpdatedAt = Now };

    private static OutboxEmail NewEmail(Guid userId) => new()
    {
        UserId = userId,
        ToEmail = "a@learnops.test",
        Kind = EmailKind.TokenReuseAlert,
        Priority = 2,
        Language = Common.UiLanguage.Vi,
        Status = EmailStatus.Sent,
        ExpiresAt = Now,
        ScheduledFor = Now,
        CreatedAt = Now,
    };
}
