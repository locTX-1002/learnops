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
using LearnOps.Api.Modules.Platform.Email;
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

// FR-04, BR-20, BR-31, BR-36, NFR-07, TC-65c, TC-166, TC-183.
public sealed class TagTests : IClassFixture<TagTests.TagHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);

    private readonly DatabaseFixture database;
    private readonly TagHost host;

    public TagTests(TagHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC65c_Dung_lai_tag_chi_con_tren_loi_trong_thung_rac()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        var tagT1 = new Tag { UserId = user.Id, Name = "docker", CreatedAt = BaseTime };
        var trashedLog = new ErrorLog { UserId = user.Id, Symptom = "Cũ", DeletedAt = BaseTime, CreatedAt = BaseTime, UpdatedAt = BaseTime };
        await using (var db = database.CreateContext())
        {
            db.Tags.Add(tagT1);
            db.ErrorLogs.Add(trashedLog);
            db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = trashedLog.Id, TagId = tagT1.Id });
            await db.SaveChangesAsync(Ct);
        }

        Guid newLogId;
        using (var client = host.Api.CreateBffClient(clientIp: "10.23.1.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await client.PostAsJsonAsync("/api/error-logs", new { symptom = "Mới", tags = new[] { "Docker" } }, Ct);
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            newLogId = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        await using (var db = database.CreateContext())
        {
            var tags = await db.Tags.AsNoTracking().Where(t => t.UserId == user.Id && t.Name == "docker").ToListAsync(Ct);
            var only = Assert.Single(tags);
            Assert.Equal(tagT1.Id, only.Id);
            Assert.True(await db.ErrorLogTags.AsNoTracking().AnyAsync(x => x.ErrorLogId == newLogId && x.TagId == tagT1.Id, Ct));
        }
    }

    [Fact]
    public async Task TC183_Goi_y_tag_sap_xep_thoat_ky_tu_LIKE_an_tag_mo_coi_va_bien_limit_prefix()
    {
        var spy = new TagQuerySpyInterceptor();
        var customLogs = new LogCollector();
        await using var customApi = CreateCustomHost(spy, customLogs);

        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);

        await SeedTagWithLogsAsync(userA.Id, "ef-core", liveCount: 3, trashedCount: 0);
        await SeedTagWithLogsAsync(userA.Id, "efcore", liveCount: 1, trashedCount: 0);
        await SeedTagWithLogsAsync(userA.Id, "ef_a", liveCount: 0, trashedCount: 1);
        await SeedTagWithLogsAsync(userA.Id, "ef-cu", liveCount: 0, trashedCount: 0); // mồ côi
        await SeedTagWithLogsAsync(userA.Id, "ef\\x", liveCount: 1, trashedCount: 0);
        await SeedTagWithLogsAsync(userB.Id, "ef-b", liveCount: 2, trashedCount: 0);

        string[] efRequestLogs;
        using (var client = customApi.CreateBffClient(clientIp: "10.23.2.1"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);

            // (a) Gợi ý với EF: dùng nhiều lên trước, tag mồ côi và của B bị ẩn, đếm bằng 1 câu SQL.
            spy.Reset();
            var resEf = await (await client.GetAsync("/api/tags?prefix=%20EF%00%20", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, spy.Count);
            var itemsEf = resEf.GetProperty("items").EnumerateArray()
                .Select(x => (x.GetProperty("name").GetString()!, x.GetProperty("usageCount").GetInt32()))
                .ToArray();
            Assert.Equal([("ef-core", 3), ("ef\\x", 1), ("efcore", 1), ("ef_a", 0)], itemsEf);

            // (b) Thoát _, %, \.
            var efLogsBefore = customLogs.Lines.Count;
            var resUnderscore = await (await client.GetAsync("/api/tags?prefix=ef_", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            efRequestLogs = customLogs.Lines.Skip(efLogsBefore).ToArray();
            var namesUnderscore = resUnderscore.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("name").GetString()!).ToArray();
            Assert.Equal(["ef_a"], namesUnderscore);

            var resPercent = await (await client.GetAsync("/api/tags?prefix=%25", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Empty(resPercent.GetProperty("items").EnumerateArray());

            var resBackslash = await (await client.GetAsync("/api/tags?prefix=ef%5C", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(["ef\\x"], resBackslash.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("name").GetString()!).ToArray());

            // (c) Biên limit 0/21 và prefix 31 -> 400.
            await ProblemAssert.IsAsync(await client.GetAsync("/api/tags?limit=0", Ct), HttpStatusCode.BadRequest, "validation_failed");
            await ProblemAssert.IsAsync(await client.GetAsync("/api/tags?limit=21", Ct), HttpStatusCode.BadRequest, "validation_failed");
            await ProblemAssert.IsAsync(await client.GetAsync($"/api/tags?prefix={new string('p', 31)}", Ct), HttpStatusCode.BadRequest, "validation_failed");

            // prefix 30 hợp lệ.
            var res30 = await client.GetAsync($"/api/tags?prefix={new string('p', 30)}", Ct);
            Assert.Equal(HttpStatusCode.OK, res30.StatusCode);
        }

        // Biên limit 1, 10 mặc định, 20.
        var userMany = await database.AddUserAsync(Ct);
        var tokenMany = await CreateAccessTokenAsync(userMany.Id);
        for (var i = 0; i < 25; i++)
        {
            await SeedTagWithLogsAsync(userMany.Id, $"tg-{i:00}", liveCount: 1, trashedCount: 0);
        }

        using (var client = host.Api.CreateBffClient(clientIp: "10.23.2.2"))
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokenMany);
            Assert.Equal(10, (await (await client.GetAsync("/api/tags", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items").GetArrayLength());
            Assert.Equal(1, (await (await client.GetAsync("/api/tags?limit=1", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items").GetArrayLength());
            Assert.Equal(20, (await (await client.GetAsync("/api/tags?limit=20", Ct)).Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items").GetArrayLength());
        }

        // NFR-07: khẳng định đã thu ít nhất một dòng log /api/tags từ request prefix=ef_ và không ghi prefix vào log.
        Assert.Contains(efRequestLogs, line => line.Contains("/api/tags", StringComparison.Ordinal));
        Assert.DoesNotContain(efRequestLogs, line => line.Contains("ef_", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC166_Hai_loi_cung_tag_moi_nguoc_thu_tu_va_job_don_tag_mo_coi_tat_dinh()
    {
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);

        // (a) Hai lỗi cùng tạo tag mới "Docker", chờ nhau trên khóa tags rồi cả hai cùng thành công, chỉ 1 dòng tag.
        var insertGate = new PauseOnTagSqlInterceptor("INSERT INTO tags", executeAfter: true);
        await using (var customApi = CreateCustomHost(insertGate))
        using (var c1 = customApi.CreateBffClient(clientIp: "10.23.3.1"))
        using (var c2 = customApi.CreateBffClient(clientIp: "10.23.3.2"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            c2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            insertGate.Arm();
            var t1 = c1.PostAsJsonAsync("/api/error-logs", new { symptom = "L1", tags = new[] { "Docker" } }, Ct);
            await insertGate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var t2 = c2.PostAsJsonAsync("/api/error-logs", new { symptom = "L2", tags = new[] { "docker" } }, Ct);
            var waited = await WaitForLockAsync(database.ApiConnectionString, "tags", Ct);
            Assert.True(waited, "Request thứ hai phải chờ giao dịch thứ nhất nhả khóa trên tags.");
            insertGate.Release();

            using var r1 = await t1;
            using var r2 = await t2;
            Assert.Equal(HttpStatusCode.Created, r1.StatusCode);
            Assert.Equal(HttpStatusCode.Created, r2.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id && t.Name == "docker", Ct));
            Assert.Equal(2, await db.ErrorLogTags.AsNoTracking().CountAsync(x => db.Tags.Any(t => t.Id == x.TagId && t.UserId == user.Id && t.Name == "docker"), Ct));
        }

        // (b) Hai lỗi gửi ngược thứ tự ["k8s", "alpha"] và ["alpha", "k8s"] -> cả hai đều khóa "alpha" trước, không deadlock.
        var orderGate = new PauseOnTagSqlInterceptor("FOR KEY SHARE", executeAfter: true, recordLockNames: true);
        await using (var customApi = CreateCustomHost(orderGate))
        using (var c1 = customApi.CreateBffClient(clientIp: "10.23.3.3"))
        using (var c2 = customApi.CreateBffClient(clientIp: "10.23.3.4"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            c2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            orderGate.Arm();
            var t1 = c1.PostAsJsonAsync("/api/error-logs", new { symptom = "Ord1", tags = new[] { "k8s", "alpha" } }, Ct);
            await orderGate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var t2 = c2.PostAsJsonAsync("/api/error-logs", new { symptom = "Ord2", tags = new[] { "alpha", "k8s" } }, Ct);
            var waited = await WaitForLockAsync(database.ApiConnectionString, "tags", Ct);
            Assert.True(waited, "Request thứ hai phải chờ giao dịch thứ nhất nhả khóa trên tags.");
            orderGate.Release();

            using var r1 = await t1;
            using var r2 = await t2;
            Assert.Equal(HttpStatusCode.Created, r1.StatusCode);
            Assert.Equal(HttpStatusCode.Created, r2.StatusCode);
        }

        // Chứng minh cả hai request (kể cả ["k8s", "alpha"]) đều khóa "alpha" trước "k8s".
        Assert.Equal(2, orderGate.LockedTagsByConnection.Count);
        Assert.All(orderGate.LockedTagsByConnection, names => Assert.Equal(["alpha", "k8s"], names));

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id && t.Name == "alpha", Ct));
            Assert.Equal(1, await db.Tags.AsNoTracking().CountAsync(t => t.UserId == user.Id && t.Name == "k8s", Ct));
        }

        // (c1) Tag mồ côi "cu": job xóa giữa INSERT ON CONFLICT DO NOTHING và SELECT FOR KEY SHARE -> vòng lặp tạo lại tag và gắn được.
        var orphan1 = await SeedTagWithLogsAsync(user.Id, "cu", liveCount: 0, trashedCount: 0);
        var beforeSelectGate = new PauseOnTagSqlInterceptor("FOR KEY SHARE", executeAfter: false);
        Guid createdC1;
        await using (var customApi = CreateCustomHost(beforeSelectGate))
        using (var c1 = customApi.CreateBffClient(clientIp: "10.23.3.5"))
        {
            c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            beforeSelectGate.Arm();
            var postTask = c1.PostAsJsonAsync("/api/error-logs", new { symptom = "C1", tags = new[] { "cu" } }, Ct);
            await beforeSelectGate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            Assert.Equal(1, await DeleteOrphanTagAsync(orphan1));
            beforeSelectGate.Release();

            using var res = await postTask;
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            createdC1 = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
        }

        await using (var db = database.CreateContext())
        {
            var tagAfter = await db.Tags.AsNoTracking().SingleAsync(t => t.UserId == user.Id && t.Name == "cu", Ct);
            Assert.NotEqual(orphan1, tagAfter.Id);
            Assert.True(await db.ErrorLogTags.AsNoTracking().AnyAsync(x => x.ErrorLogId == createdC1 && x.TagId == tagAfter.Id, Ct));
        }

        // (c2) Tag mồ côi "cu-2": lưu lỗi giữ FOR KEY SHARE trước -> job dọn (FOR UPDATE SKIP LOCKED theo BR-36) bỏ qua, xóa 0 dòng.
        var orphan2 = await SeedTagWithLogsAsync(user.Id, "cu-2", liveCount: 0, trashedCount: 0);
        var afterSelectGate = new PauseOnTagSqlInterceptor("FOR KEY SHARE", executeAfter: true);
        Guid createdC2;
        await using (var customApi = CreateCustomHost(afterSelectGate))
        using (var c2 = customApi.CreateBffClient(clientIp: "10.23.3.6"))
        {
            c2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            afterSelectGate.Arm();
            var postTask = c2.PostAsJsonAsync("/api/error-logs", new { symptom = "C2", tags = new[] { "cu-2" } }, Ct);
            await afterSelectGate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            var deletedWhileLocked = await DeleteOrphanTagAsync(orphan2);
            afterSelectGate.Release();

            using var res = await postTask;
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            createdC2 = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
            Assert.Equal(0, deletedWhileLocked);
        }

        await using (var db = database.CreateContext())
        {
            var tagAfter = await db.Tags.AsNoTracking().SingleAsync(t => t.UserId == user.Id && t.Name == "cu-2", Ct);
            Assert.Equal(orphan2, tagAfter.Id);
            Assert.True(await db.ErrorLogTags.AsNoTracking().AnyAsync(x => x.ErrorLogId == createdC2 && x.TagId == orphan2, Ct));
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

    private async Task<int> DeleteOrphanTagAsync(Guid tagId)
    {
        await using var conn = new NpgsqlConnection(database.ApiConnectionString);
        await conn.OpenAsync(Ct);
        // Bám BR-36: bỏ qua tag đang bị khóa bằng FOR UPDATE SKIP LOCKED để không xóa nhầm tag đang gắn.
        await using var cmd = new NpgsqlCommand(
            """
            DELETE FROM tags
            WHERE id IN (
                SELECT t.id
                FROM tags AS t
                WHERE t.id = @id
                  AND NOT EXISTS (SELECT 1 FROM error_log_tags AS elt WHERE elt.tag_id = t.id)
                FOR UPDATE SKIP LOCKED
            )
            """,
            conn);
        cmd.Parameters.AddWithValue("id", tagId);
        return await cmd.ExecuteNonQueryAsync(Ct);
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "TagTest/1.0", IPAddress.Parse("10.23.9.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<Guid> SeedTagWithLogsAsync(Guid userId, string name, int liveCount, int trashedCount)
    {
        await using var db = database.CreateContext();
        var tag = new Tag { UserId = userId, Name = name, CreatedAt = BaseTime };
        db.Tags.Add(tag);

        for (var i = 0; i < liveCount; i++)
        {
            var log = new ErrorLog { UserId = userId, Symptom = $"{name}-live-{i}", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            db.ErrorLogs.Add(log);
            db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = log.Id, TagId = tag.Id });
        }

        for (var i = 0; i < trashedCount; i++)
        {
            var log = new ErrorLog { UserId = userId, Symptom = $"{name}-trash-{i}", DeletedAt = BaseTime, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            db.ErrorLogs.Add(log);
            db.ErrorLogTags.Add(new ErrorLogTag { ErrorLogId = log.Id, TagId = tag.Id });
        }

        await db.SaveChangesAsync(Ct);
        return tag.Id;
    }

    private WebApplicationFactory<Program> CreateCustomHost(IInterceptor interceptor, LogCollector? logs = null) =>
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
            if (logs is not null)
            {
                builder.ConfigureLogging(logging => logging.AddProvider(logs));
            }

            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(host.Clock);
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
            });
        });

    public sealed class TagHost(DatabaseFixture database) : IAsyncLifetime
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

    private sealed class TagQuerySpyInterceptor : DbCommandInterceptor
    {
        private int _count;

        public int Count => Volatile.Read(ref _count);

        public void Reset() => Interlocked.Exchange(ref _count, 0);

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM tags", StringComparison.OrdinalIgnoreCase))
            {
                Interlocked.Increment(ref _count);
            }

            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class PauseOnTagSqlInterceptor(string marker, bool executeAfter, bool recordLockNames = false) : DbCommandInterceptor
    {
        private int _armed;
        private readonly Dictionary<DbConnection, List<string>> _lockedByConn = [];
        private readonly Lock _namesLock = new();

        public IReadOnlyList<IReadOnlyList<string>> LockedTagsByConnection
        {
            get
            {
                lock (_namesLock)
                {
                    return [.. _lockedByConn.Values.Select(v => (IReadOnlyList<string>)[.. v])];
                }
            }
        }

        public TaskCompletionSource Entered { get; private set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        private TaskCompletionSource _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Arm()
        {
            Entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
            lock (_namesLock)
            {
                _lockedByConn.Clear();
            }

            Interlocked.Exchange(ref _armed, 1);
        }

        public void Release() => _gate.TrySetResult();

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (recordLockNames && IsTagLockSql(command.CommandText) && command.Connection is { } conn)
            {
                var nameParam = command.Parameters.Cast<DbParameter>().FirstOrDefault(p => p.Value is string);
                if (nameParam?.Value is string tagName)
                {
                    lock (_namesLock)
                    {
                        if (!_lockedByConn.TryGetValue(conn, out var list))
                        {
                            list = [];
                            _lockedByConn[conn] = list;
                        }

                        list.Add(tagName);
                    }
                }
            }

            if (!executeAfter && Matches(command.CommandText))
            {
                await PauseAsync(cancellationToken);
            }

            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (executeAfter && Matches(command.CommandText))
            {
                await PauseAsync(cancellationToken);
            }

            return await base.ReaderExecutedAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<int> NonQueryExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, int result, CancellationToken cancellationToken = default)
        {
            if (executeAfter && Matches(command.CommandText))
            {
                await PauseAsync(cancellationToken);
            }

            return await base.NonQueryExecutedAsync(command, eventData, result, cancellationToken);
        }

        private bool IsTagLockSql(string sql) =>
            sql.Contains("tags", StringComparison.OrdinalIgnoreCase)
            && sql.Contains(marker, StringComparison.OrdinalIgnoreCase);

        private bool Matches(string sql) =>
            IsTagLockSql(sql)
            && Interlocked.CompareExchange(ref _armed, 0, 1) == 1;

        private async Task PauseAsync(CancellationToken cancellationToken)
        {
            Entered.TrySetResult();
            await _gate.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
        }
    }
}
