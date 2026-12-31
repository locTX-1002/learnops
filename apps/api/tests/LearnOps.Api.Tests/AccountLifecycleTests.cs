using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LearnOps.Api.Tests;

// FR-09, FR-12 (phiên), FR-15 (xuất dữ liệu), BR-28.
public sealed class AccountLifecycleTests(AccountLifecycleTests.LifecycleHost host) : IClassFixture<AccountLifecycleTests.LifecycleHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 28, 3, 0, 0, TimeSpan.Zero); // 10:00 +07:00
    private readonly DatabaseFixture database = host.Db;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Phien_liet_ke_dang_xuat_tu_xa_chan_IDOR_va_khong_tu_xoa_phien_hien_tai()
    {
        host.Clock.SetUtcNow(BaseTime);
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var sA1 = await CreateSessionAsync(userA.Id, "BrowserA-1");
        var sA2 = await CreateSessionAsync(userA.Id, "BrowserA-2");
        var sA3 = await CreateSessionAsync(userA.Id, "BrowserA-3");
        var sB1 = await CreateSessionAsync(userB.Id, "BrowserB-1");

        using var clientA = NewClient(sA1.AccessToken);

        // Liệt kê chỉ thấy 3 phiên của A, phiên hiện tại đứng đầu.
        using (var listRes = await clientA.GetAsync("/api/me/sessions", Ct))
        {
            Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
            var body = await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            var items = body.GetProperty("items");
            Assert.Equal(3, items.GetArrayLength());
            Assert.Equal(sA1.SessionId, items[0].GetProperty("id").GetGuid());
            Assert.True(items[0].GetProperty("isCurrent").GetBoolean());
            Assert.DoesNotContain(items.EnumerateArray(), x => x.GetProperty("id").GetGuid() == sB1.SessionId);
        }

        // Không được thu hồi phiên hiện tại qua endpoint này.
        using (var selfRes = await clientA.DeleteAsync($"/api/me/sessions/{sA1.SessionId}", Ct))
        {
            await ProblemAssert.IsAsync(selfRes, HttpStatusCode.BadRequest, "validation_failed");
        }

        // IDOR: thu hồi phiên của B phải trả 404 và phiên B vẫn sống.
        using (var idorRes = await clientA.DeleteAsync($"/api/me/sessions/{sB1.SessionId}", Ct))
        {
            await ProblemAssert.IsAsync(idorRes, HttpStatusCode.NotFound, "not_found");
        }

        // Thu hồi một phiên khác của A.
        using (var revokeOne = await clientA.DeleteAsync($"/api/me/sessions/{sA2.SessionId}", Ct))
        {
            Assert.Equal(HttpStatusCode.NoContent, revokeOne.StatusCode);
        }

        // Thu hồi các phiên còn lại trừ phiên hiện tại.
        using (var revokeOthers = await clientA.PostAsync("/api/me/sessions/revoke-others", null, Ct))
        {
            Assert.Equal(HttpStatusCode.OK, revokeOthers.StatusCode);
            var body = await revokeOthers.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(1, body.GetProperty("revokedCount").GetInt32());
        }

        await using var db = database.CreateContext();
        Assert.Null((await db.Sessions.SingleAsync(s => s.Id == sA1.SessionId, Ct)).RevokedAt);
        Assert.Equal(SessionRevokeReason.Remote, (await db.Sessions.SingleAsync(s => s.Id == sA2.SessionId, Ct)).RevokeReason);
        Assert.Equal(SessionRevokeReason.LogoutOthers, (await db.Sessions.SingleAsync(s => s.Id == sA3.SessionId, Ct)).RevokeReason);
        Assert.Null((await db.Sessions.SingleAsync(s => s.Id == sB1.SessionId, Ct)).RevokedAt);
    }

    [Fact]
    public async Task Xuat_du_lieu_tra_zip_chua_du_lieu_cua_minh_bo_thung_rac_va_gioi_han_1_lan_ngay()
    {
        host.Clock.SetUtcNow(BaseTime);
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var sessionA = await CreateSessionAsync(userA.Id, "ExportBrowser");

        var rA = new Roadmap { UserId = userA.Id, Title = "Lộ trình A", CreatedAt = BaseTime, UpdatedAt = BaseTime };
        var rTrash = new Roadmap { UserId = userA.Id, Title = "Đã xóa", DeletedAt = BaseTime, CreatedAt = BaseTime, UpdatedAt = BaseTime };
        var rB = new Roadmap { UserId = userB.Id, Title = "Lộ trình B bí mật", CreatedAt = BaseTime, UpdatedAt = BaseTime };
        await using (var db = database.CreateContext())
        {
            db.Roadmaps.AddRange(rA, rTrash, rB);
            var kept = new Note { UserId = userA.Id, Title = "Ghi chú ASP.NET", ContentMd = "# Hello LearnOps", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var trashed = new Note { UserId = userA.Id, Title = "Ghi chú xóa", ContentMd = "secret-trash", DeletedAt = BaseTime, CreatedAt = BaseTime, UpdatedAt = BaseTime };
            var other = new Note { UserId = userB.Id, Title = "Ghi chú B", ContentMd = "secret-user-b", CreatedAt = BaseTime, UpdatedAt = BaseTime };
            db.Notes.AddRange(kept, trashed, other);
            foreach (var (note, question) in new[] { (kept, "cau-hoi-cua-A"), (trashed, "cau-hoi-trong-thung-rac"), (other, "cau-hoi-cua-B") })
            {
                var set = new AiQuestionSet { UserId = note.UserId, NoteId = note.Id, NoteRowVersion = 0, Provider = "gemini", Model = "m", PromptVersion = "v1", Language = "vi", Status = "done", CreatedAt = BaseTime };
                db.AiQuestionSets.Add(set);
                db.AiQuestions.Add(new AiQuestion { QuestionSetId = set.Id, Position = 1, Question = question, Answer = "a", Citation = "c" });
            }

            db.ErrorLogs.Add(new ErrorLog { UserId = userA.Id, Symptom = "NullRef A", CreatedAt = BaseTime, UpdatedAt = BaseTime });
            await db.SaveChangesAsync(Ct);
        }

        using var client = NewClient(sessionA.AccessToken);
        using (var res = await client.GetAsync("/api/me/export", Ct))
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal("application/zip", res.Content.Headers.ContentType?.MediaType);
            await using var zipStream = await res.Content.ReadAsStreamAsync(Ct);
            using var archive = new ZipArchive(zipStream, ZipArchiveMode.Read);

            var entryNames = archive.Entries.Select(e => e.FullName).ToList();
            Assert.Contains("account.json", entryNames);
            Assert.Contains("roadmaps.json", entryNames);
            Assert.Contains("error-logs.json", entryNames);
            Assert.Contains("notes/index.json", entryNames);
            Assert.Contains(entryNames, name => name.StartsWith("notes/", StringComparison.Ordinal) && name.EndsWith(".md", StringComparison.Ordinal));

            var accountText = await ReadZipEntryAsync(archive, "account.json");
            using var accountDoc = JsonDocument.Parse(accountText);
            Assert.Equal(1, accountDoc.RootElement.GetProperty("dailyGoal").GetInt32());

            var roadmapsText = await ReadZipEntryAsync(archive, "roadmaps.json");
            Assert.Contains(rA.Id.ToString(), roadmapsText);
            Assert.DoesNotContain(rTrash.Id.ToString(), roadmapsText);
            Assert.DoesNotContain(rB.Id.ToString(), roadmapsText);

            var questionsText = await ReadZipEntryAsync(archive, "ai-questions.json");
            Assert.Contains("cau-hoi-cua-A", questionsText);
            Assert.DoesNotContain("cau-hoi-trong-thung-rac", questionsText);
            Assert.DoesNotContain("cau-hoi-cua-B", questionsText);

            var mdEntry = archive.Entries.Single(e => e.FullName.EndsWith(".md", StringComparison.Ordinal));
            var mdText = await ReadZipEntryAsync(archive, mdEntry.FullName);
            Assert.Equal("# Hello LearnOps", mdText);
        }

        // Lần gọi thứ hai cùng ngày giờ Việt Nam phải bị chặn 429 kèm Retry-After.
        using (var res2 = await client.GetAsync("/api/me/export", Ct))
        {
            await ProblemAssert.IsAsync(res2, HttpStatusCode.TooManyRequests, "rate_limited");
            Assert.True(res2.Headers.RetryAfter?.Delta is { TotalSeconds: > 0 });
        }
    }

    [Fact]
    public async Task Bam_xoa_tai_khoan_hai_lan_cung_luc_thi_lan_sau_nhan_dung_han_xoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var session = await CreateSessionAsync(user.Id, "DoubleDelete");
        var dueAt = BaseTime.AddDays(7);
        using var client = NewClient(session.AccessToken);

        // Lệnh thứ nhất đã đổi trạng thái nhưng chưa commit, nên lệnh thứ hai đọc thấy tài khoản còn hoạt động rồi chờ khóa.
        await using var first = database.CreateContext();
        await using var tx = await first.Database.BeginTransactionAsync(Ct);
        await first.Users.Where(u => u.Id == user.Id)
            .ExecuteUpdateAsync(u => u
                .SetProperty(x => x.Status, AccountStatus.PendingDeletion)
                .SetProperty(x => x.DeletionDueAt, dueAt), Ct);
        var firstPid = (await first.Database.SqlQuery<int>($"SELECT pg_backend_pid() AS \"Value\"").ToListAsync(Ct))[0];

        var second = client.PostAsJsonAsync("/api/me/delete", new { email = user.Email }, Ct);
        await using (var watcher = database.CreateContext())
        {
            var deadline = DateTime.UtcNow.AddSeconds(15);
            while (!(await watcher.Database
                .SqlQuery<bool>($"SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE {firstPid} = ANY(pg_blocking_pids(pid))) AS \"Value\"")
                .ToListAsync(Ct))[0])
            {
                Assert.True(DateTime.UtcNow < deadline, "Lệnh thứ hai không chờ khóa của lệnh thứ nhất.");
                await Task.Delay(20, Ct);
            }
        }

        await tx.CommitAsync(Ct);
        using var response = await second;
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(dueAt, body.GetProperty("deletionDueAt").GetDateTimeOffset());
    }

    [Fact]
    public async Task Xoa_tai_khoan_kiem_reauth_thu_hoi_phien_chan_api_cho_huy_va_job_xoa_cung()
    {
        host.Clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var s1 = await CreateSessionAsync(user.Id, "DeleteBrowser-1");
        var s2 = await CreateSessionAsync(user.Id, "DeleteBrowser-2");

        // Đặt auth_time cũ > 10 phút -> 403 reauth_required.
        await using (var db = database.CreateContext())
        {
            await db.Sessions.Where(s => s.Id == s1.SessionId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.AuthTime, BaseTime.AddMinutes(-15)), Ct);
        }

        using (var staleClient = NewClient(s1.AccessToken))
        {
            using var res = await staleClient.PostAsJsonAsync("/api/me/delete", new { email = user.Email }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Forbidden, "reauth_required");
        }

        // Cập nhật lại auth_time mới để mô phỏng xác thực lại thành công.
        await using (var db = database.CreateContext())
        {
            await db.Sessions.Where(s => s.Id == s1.SessionId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.AuthTime, BaseTime), Ct);
        }

        using (var client = NewClient(s1.AccessToken))
        {
            using var badEmail = await client.PostAsJsonAsync("/api/me/delete", new { email = "wrong@learnops.test" }, Ct);
            await ProblemAssert.IsAsync(badEmail, HttpStatusCode.BadRequest, "validation_failed");

            using var deleteRes = await client.PostAsJsonAsync("/api/me/delete", new { email = user.Email }, Ct);
            Assert.Equal(HttpStatusCode.OK, deleteRes.StatusCode);
            var body = await deleteRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("pending_deletion", body.GetProperty("status").GetString());
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(AccountStatus.PendingDeletion, (await db.Users.SingleAsync(u => u.Id == user.Id, Ct)).Status);
            Assert.NotNull((await db.Sessions.SingleAsync(s => s.Id == s1.SessionId, Ct)).RevokedAt);
            Assert.NotNull((await db.Sessions.SingleAsync(s => s.Id == s2.SessionId, Ct)).RevokedAt);
            Assert.Contains(await db.EmailOutbox.Where(e => e.UserId == user.Id).ToListAsync(Ct), e => e.Kind == EmailKind.DeletionScheduled);
        }

        // Phiên mới đăng nhập lại trong 7 ngày bị chặn 403 account_pending_deletion ở API thường nhưng vẫn gọi được /api/me và hủy xóa.
        var recoverySession = await CreateSessionAsync(user.Id, "RecoveryBrowser");
        using (var recoveryClient = NewClient(recoverySession.AccessToken))
        {
            using var blocked = await recoveryClient.GetAsync("/api/dashboard", Ct);
            await ProblemAssert.IsAsync(blocked, HttpStatusCode.Forbidden, "account_pending_deletion");

            using var me = await recoveryClient.GetAsync("/api/me", Ct);
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            Assert.Equal("pending_deletion", (await me.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("status").GetString());

            using var cancel = await recoveryClient.PostAsync("/api/me/delete/cancel", null, Ct);
            Assert.Equal(HttpStatusCode.OK, cancel.StatusCode);

            using var dashboard = await recoveryClient.GetAsync("/api/dashboard", Ct);
            Assert.Equal(HttpStatusCode.OK, dashboard.StatusCode);
        }

        // Kiểm bước cleanup xóa cứng tài khoản đã quá hạn 7 ngày.
        var expiredUser = await database.AddUserAsync(Ct);
        await using (var db = database.CreateContext())
        {
            await db.Users.Where(u => u.Id == expiredUser.Id)
                .ExecuteUpdateAsync(u => u
                    .SetProperty(x => x.Status, AccountStatus.PendingDeletion)
                    .SetProperty(x => x.DeletionDueAt, BaseTime.AddMinutes(-1)), Ct);
            db.Roadmaps.Add(new Roadmap { UserId = expiredUser.Id, Title = "Sắp bị xóa", CreatedAt = BaseTime, UpdatedAt = BaseTime });
            await db.SaveChangesAsync(Ct);

            var deleted = await new PendingDeletionCleanup(db).RunAsync(new CleanupTime(BaseTime, BaseTime.AddMinutes(-1)), Ct);
            Assert.Equal(1, deleted);
            Assert.False(await db.Users.AnyAsync(u => u.Id == expiredUser.Id, Ct));
            Assert.False(await db.Roadmaps.IgnoreQueryFilters().AnyAsync(r => r.UserId == expiredUser.Id, Ct));
            Assert.True(await db.Users.AnyAsync(u => u.Id == user.Id, Ct));
        }
    }

    [Fact]
    public async Task Ghi_chu_cung_ten_tao_sat_nhau_khong_trung_ten_file_trong_goi_tai_ve()
    {
        var user = await database.AddUserAsync(Ct);
        await using var db = database.CreateContext();
        foreach (var title in new[] { "Khóa ngoại Đơn", "Khóa ngoại Đơn", null, null })
        {
            db.Notes.Add(new Note { UserId = user.Id, Title = title, ContentMd = "x", CreatedAt = BaseTime, UpdatedAt = BaseTime });
        }

        await db.SaveChangesAsync(Ct);

        var names = (await new NoteDataExportSource(db).ExportAsync(user.Id, Ct))
            .Select(e => e.Path).Where(p => p.EndsWith(".md", StringComparison.Ordinal)).ToList();

        Assert.Equal(4, names.Distinct().Count());
        Assert.Equal(2, names.Count(n => n.StartsWith("notes/khoa-ngoai-don-", StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData(AccountStatus.PendingDeletion, true)]
    [InlineData(AccountStatus.Active, false)]
    public async Task Dang_ky_trung_email_dang_cho_xoa_thi_email_nhac_dang_nhap_de_huy(AccountStatus status, bool mentionsDeletion)
    {
        var user = await database.AddUserAsync(Ct);
        var claimedUntil = BaseTime.AddMinutes(5);
        // Bộ dựng chỉ chạy khi email đang nằm trong hàng đợi và do chính nó giữ.
        var queued = new OutboxEmail
        {
            UserId = user.Id,
            ToEmail = user.Email,
            Kind = EmailKind.AlreadyRegistered,
            Priority = 1,
            Language = Common.UiLanguage.Vi,
            Status = EmailStatus.Sending,
            ClaimedUntil = claimedUntil,
            Attempts = 1,
            ExpiresAt = BaseTime.AddHours(1),
            ScheduledFor = BaseTime,
            CreatedAt = BaseTime,
        };
        await using (var db = database.CreateContext())
        {
            db.EmailOutbox.Add(queued);
            await db.SaveChangesAsync(Ct);
            await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(u => u
                .SetProperty(x => x.Status, status)
                .SetProperty(x => x.DeletionDueAt, status == AccountStatus.PendingDeletion ? BaseTime.AddDays(7) : null), Ct);
        }

        using var scope = host.Api.Services.CreateScope();
        CultureInfo.CurrentUICulture = CultureInfo.GetCultureInfo("vi");
        var composer = scope.ServiceProvider.GetServices<IEmailComposer>().Single(c => c.Kind == EmailKind.AlreadyRegistered);
        var content = await composer.ComposeAsync(
            new QueuedEmail(queued.Id, queued.Kind, queued.ToEmail, user.Id, null, null, queued.Language, claimedUntil),
            Ct);

        Assert.Equal(mentionsDeletion, string.Join(' ', content.Paragraphs).Contains("chờ xóa", StringComparison.Ordinal));
    }

    private async Task<SessionTokens> CreateSessionAsync(Guid userId, string userAgent)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        return await sessions.CreateAsync(userId, userAgent, IPAddress.Parse("10.22.0.1"), Ct);
    }

    private HttpClient NewClient(string token)
    {
        var client = host.Api.CreateBffClient(clientIp: "10.22.0.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private static async Task<string> ReadZipEntryAsync(ZipArchive archive, string name)
    {
        var entry = archive.GetEntry(name)!;
        await using var stream = entry.Open();
        using var reader = new StreamReader(stream);
        return await reader.ReadToEndAsync(Ct);
    }

    public sealed class LifecycleHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public DatabaseFixture Db { get; } = database;

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public ValueTask InitializeAsync()
        {
            var signingKey = ApiFactory.GenerateTestSigningKeyPem();
            var hmacKey = ApiFactory.GenerateTestCodeHmacKey();
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", signingKey);
                builder.UseSetting("Auth:CodeHmacKey", hmacKey);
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
