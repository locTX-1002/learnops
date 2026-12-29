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
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

/// <summary>Host và dữ liệu mẫu dùng chung cho bốn lớp test Thùng rác. Mỗi test tự tạo người dùng riêng.</summary>
public abstract class TrashTestBase : IClassFixture<TrashTestBase.TrashHost>
{
    protected static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);
    protected static readonly DateTimeOffset Yesterday = BaseTime.AddDays(-1);

    protected TrashTestBase(TrashHost host)
    {
        Host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    protected static CancellationToken Ct => TestContext.Current.CancellationToken;

    protected TrashHost Host { get; }

    protected DatabaseFixture Database => Host.Db;

    protected sealed record Account(Guid Id, string Token);

    protected sealed record Tree(Guid RoadmapId, IReadOnlyList<Guid> Weeks, IReadOnlyDictionary<string, Guid> Items)
    {
        public Guid this[string title] => Items[title];
    }

    protected async Task<Account> AddAccountAsync()
    {
        var user = await Database.AddUserAsync(Ct);
        using var scope = Host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(user.Id, "TrashTest/1.0", IPAddress.Parse("10.27.0.1"), Ct);
        return new Account(user.Id, tokens.AccessToken);
    }

    /// <summary>Tạo lộ trình với mỗi tuần là một mảng tên mục; vị trí tuần, mục đánh từ 1.</summary>
    protected async Task<Tree> SeedTreeAsync(Guid userId, string title, params string[][] weeks)
    {
        await using var db = Database.CreateContext();
        var roadmap = new Roadmap { UserId = userId, Title = title, CreatedAt = Yesterday, UpdatedAt = Yesterday };
        db.Roadmaps.Add(roadmap);
        await db.SaveChangesAsync(Ct);

        var weekIds = new List<Guid>();
        var items = new Dictionary<string, Guid>();
        for (var w = 0; w < weeks.Length; w++)
        {
            var week = new Week
            {
                UserId = userId,
                RoadmapId = roadmap.Id,
                Position = w + 1,
                Name = $"Tuần {w + 1}",
                CreatedAt = Yesterday,
                UpdatedAt = Yesterday,
            };
            db.Weeks.Add(week);
            weekIds.Add(week.Id);
            for (var i = 0; i < weeks[w].Length; i++)
            {
                var item = new Item
                {
                    UserId = userId,
                    RoadmapId = roadmap.Id,
                    WeekId = week.Id,
                    Position = i + 1,
                    Title = weeks[w][i],
                    Status = ItemStatus.Todo,
                    CreatedAt = Yesterday,
                    UpdatedAt = Yesterday,
                };
                db.Items.Add(item);
                items[item.Title] = item.Id;
            }

            await db.SaveChangesAsync(Ct);
        }

        return new Tree(roadmap.Id, weekIds, items);
    }

    protected async Task<Guid> SeedNoteAsync(Guid userId, Guid? itemId, string? title = "Ghi chú", string content = "Nội dung")
    {
        var note = new Note
        {
            UserId = userId,
            ItemId = itemId,
            Title = title,
            ContentMd = content,
            RowVersion = 3,
            CreatedAt = Yesterday,
            UpdatedAt = Yesterday,
        };
        await using var db = Database.CreateContext();
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);
        return note.Id;
    }

    protected async Task<Guid> SeedErrorLogAsync(Guid userId, Guid? itemId, string symptom = "Lỗi", params string[] tags)
    {
        var errorLog = new ErrorLog
        {
            UserId = userId,
            ItemId = itemId,
            Symptom = symptom,
            RowVersion = 3,
            CreatedAt = Yesterday,
            UpdatedAt = Yesterday,
        };
        await using var db = Database.CreateContext();
        db.ErrorLogs.Add(errorLog);
        foreach (var name in tags)
        {
            var tag = new Tag { UserId = userId, Name = name, CreatedAt = Yesterday };
            db.Tags.Add(tag);
            db.Add(new ErrorLogTag { ErrorLogId = errorLog.Id, TagId = tag.Id });
        }

        await db.SaveChangesAsync(Ct);
        return errorLog.Id;
    }

    protected async Task<HttpResponseMessage> SendAsync(Account account, HttpMethod method, string path, object? body = null)
    {
        using var client = Host.Api.CreateBffClient(clientIp: "10.27.0.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", account.Token);
        using var request = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await client.SendAsync(request, Ct);
    }

    protected async Task<JsonElement> OkAsync(Account account, HttpMethod method, string path, object? body = null)
    {
        using var res = await SendAsync(account, method, path, body);
        var text = await res.Content.ReadAsStringAsync(Ct);
        Assert.True(res.IsSuccessStatusCode, $"{method} {path} trả {(int)res.StatusCode}: {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    /// <summary>Xóa qua API thật và trả mã lô để hoàn tác.</summary>
    protected async Task<Guid> DeleteAsync(Account account, string path) =>
        (await OkAsync(account, HttpMethod.Delete, path)).GetProperty("batchId").GetGuid();

    protected async Task<Guid> DeleteWeekAsync(Account account, Tree tree, Guid weekId, string action = "itemsAction=trash")
    {
        var version = await GetStructureVersionAsync(tree.RoadmapId);
        return await DeleteAsync(account, $"/api/weeks/{weekId}?{action}&structureVersion={version}");
    }

    protected Task<HttpResponseMessage> UndoAsync(Account account, Guid batchId) =>
        SendAsync(account, HttpMethod.Post, $"/api/trash/batches/{batchId}/undo");

    protected async Task UndoOkAsync(Account account, Guid batchId)
    {
        using var res = await UndoAsync(account, batchId);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
    }

    protected Task<JsonElement> RestoreOkAsync(Account account, string type, Guid id) =>
        OkAsync(account, HttpMethod.Post, $"/api/trash/{type}/{id}/restore");

    protected async Task<JsonElement> ProblemAsync(
        Account account, HttpMethod method, string path, HttpStatusCode status, string code)
    {
        using var res = await SendAsync(account, method, path);
        return await ProblemAssert.IsAsync(res, status, code);
    }

    protected void Advance(double seconds) => Host.Clock.Advance(TimeSpan.FromSeconds(seconds));

    protected async Task<int> GetStructureVersionAsync(Guid roadmapId)
    {
        await using var db = Database.CreateContext();
        return await db.Roadmaps.IgnoreQueryFilters().Where(r => r.Id == roadmapId).Select(r => r.StructureVersion).SingleAsync(Ct);
    }

    protected async Task<Item> GetItemAsync(Guid id)
    {
        await using var db = Database.CreateContext();
        return await db.Items.IgnoreQueryFilters().AsNoTracking().SingleAsync(i => i.Id == id, Ct);
    }

    protected async Task<Note> GetNoteAsync(Guid id)
    {
        await using var db = Database.CreateContext();
        return await db.Notes.IgnoreQueryFilters().AsNoTracking().SingleAsync(n => n.Id == id, Ct);
    }

    protected async Task<ErrorLog> GetErrorLogAsync(Guid id)
    {
        await using var db = Database.CreateContext();
        return await db.ErrorLogs.IgnoreQueryFilters().AsNoTracking().SingleAsync(e => e.Id == id, Ct);
    }

    protected async Task<Roadmap> GetRoadmapAsync(Guid id)
    {
        await using var db = Database.CreateContext();
        return await db.Roadmaps.IgnoreQueryFilters().AsNoTracking().SingleAsync(r => r.Id == id, Ct);
    }

    /// <summary>Mục còn sống của tuần dạng "1:M1 2:M2" để so cả thứ tự lẫn số vị trí.</summary>
    protected async Task<string> LayoutAsync(Guid weekId)
    {
        await using var db = Database.CreateContext();
        var rows = await db.Items.AsNoTracking().Where(i => i.WeekId == weekId).OrderBy(i => i.Position)
            .Select(i => new { i.Position, i.Title }).ToListAsync(Ct);
        return string.Join(' ', rows.Select(r => $"{r.Position}:{r.Title}"));
    }

    protected async Task<string> WeekLayoutAsync(Guid roadmapId)
    {
        await using var db = Database.CreateContext();
        var rows = await db.Weeks.AsNoTracking().Where(w => w.RoadmapId == roadmapId).OrderBy(w => w.Position)
            .Select(w => new { w.Position, w.Name }).ToListAsync(Ct);
        return string.Join(' ', rows.Select(r => $"{r.Position}:{r.Name}"));
    }

    protected async Task<List<ActivityLog>> GetLogsAsync(Guid userId, string? action = null)
    {
        await using var db = Database.CreateContext();
        var logs = await db.ActivityLogs.AsNoTracking().Where(a => a.UserId == userId).OrderBy(a => a.Id).ToListAsync(Ct);
        return [.. logs.Where(a => action is null || a.Action.ToString() == action)];
    }

    /// <summary>Ảnh chụp toàn bộ dữ liệu của một người để chứng minh request bị từ chối không đổi gì trong DB.</summary>
    protected async Task<string> SnapshotAsync(Guid userId)
    {
        await using var conn = new NpgsqlConnection(Database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand(
            """
            SELECT concat_ws(E'\n',
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM roadmaps t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM weeks t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM items t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM item_plays t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM homeworks t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM homework_criteria t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM notes t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM error_logs t WHERE user_id = @u),
                (SELECT string_agg(t::text, E'\n' ORDER BY id) FROM activity_logs t WHERE user_id = @u))
            """,
            conn);
        cmd.Parameters.AddWithValue("u", userId);
        return (string)(await cmd.ExecuteScalarAsync(Ct))!;
    }

    protected async Task<RowLock> HoldRowAsync(string table, Guid id)
    {
        var conn = new NpgsqlConnection(Database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        var tx = await conn.BeginTransactionAsync(Ct);
        await using var cmd = new NpgsqlCommand($"SELECT id FROM {table} WHERE id = @id FOR UPDATE", conn, tx);
        cmd.Parameters.AddWithValue("id", id);
        Assert.Equal(id, await cmd.ExecuteScalarAsync(Ct));
        return new RowLock(conn, tx);
    }

    /// <summary>Chờ tới khi đủ số kết nối bị chặn bởi một tiến trình; trả pid của chúng, hỏi pg_blocking_pids thay vì ngủ.</summary>
    protected async Task<int[]> WaitForBlockedAsync(int blockerPid, string queryPattern, int count, params Task[] requests)
    {
        await using var conn = new NpgsqlConnection(Database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        for (var waited = Stopwatch.StartNew(); waited.Elapsed < TimeSpan.FromSeconds(10);)
        {
            await using var cmd = new NpgsqlCommand(
                """
                SELECT coalesce(array_agg(pid), '{}')
                FROM pg_stat_activity
                WHERE datname = current_database()
                  AND wait_event_type = 'Lock'
                  AND @blocker = ANY(pg_blocking_pids(pid))
                  AND query ILIKE @pattern
                """,
                conn);
            cmd.Parameters.AddWithValue("blocker", blockerPid);
            cmd.Parameters.AddWithValue("pattern", $"%{queryPattern}%");
            var pids = (int[])(await cmd.ExecuteScalarAsync(Ct))!;
            if (pids.Length >= count)
            {
                return pids;
            }

            Assert.False(requests.Any(r => r.IsCompleted), $"Request xong trước khi chờ khóa '{queryPattern}'.");
            await Task.Delay(10, Ct);
        }

        Assert.Fail($"Không thấy {count} request chờ khóa '{queryPattern}'.");
        return [];
    }

    protected sealed class RowLock(NpgsqlConnection conn, NpgsqlTransaction tx) : IAsyncDisposable
    {
        public int Pid => conn.ProcessID;

        public Task ReleaseAsync() => tx.CommitAsync(CancellationToken.None);

        public async ValueTask DisposeAsync()
        {
            await tx.DisposeAsync();
            await conn.DisposeAsync();
        }
    }

    public sealed class TrashHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public LogCollector Logs { get; } = new();

        public DatabaseFixture Db { get; } = database;

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public ValueTask InitializeAsync()
        {
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
                builder.UseSetting("Auth:CodeHmacKey", ApiFactory.GenerateTestCodeHmacKey());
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
}
