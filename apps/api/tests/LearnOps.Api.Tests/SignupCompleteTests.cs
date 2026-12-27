using System.Data.Common;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-01, UC-01 (A3), BR-01, BR-02, BR-03, BR-37, BR-39, BR-40, BR-45, NFR-02, NFR-07.
// TC-01 (3), TC-04, TC-04b, TC-78, TC-95 (3), TC-104, TC-113, TC-129, TC-130, TC-147, TC-148, TC-150, TC-151, TC-152, TC-161.
public sealed partial class SignupCompleteTests : IClassFixture<SignupCompleteTests.SignupCompleteHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);
    private const string PublicUrl = "https://learnops.test";
    private const string SafePassword = "Learn@2026-Strong-Password";
    private const string DefaultDisplayName = "Lộc";

    private readonly SignupDatabase database;
    private readonly SignupCompleteHost host;

    public SignupCompleteTests(SignupCompleteHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
        host.Turnstile.SetPassAll();
        host.Hibp.Reset();
        host.Sender.Sent.Clear();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC01_Buoc3_Hoan_tat_bang_link_tao_user_da_xac_minh_tu_dang_nhap_va_link_dung_lai_410()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "en");

        using var completeRes = await PostCompleteAsync(ip, linkToken: creds.Token, password: SafePassword, userAgent: "TestBrowser/1.0");
        Assert.Equal(HttpStatusCode.Created, completeRes.StatusCode);
        Assert.NotNull(completeRes.Headers.Location);

        var body = await completeRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var properties = body.EnumerateObject().Select(p => p.Name).Order().ToArray();
        Assert.Equal(
            ["accessToken", "accessTokenExpiresAt", "refreshToken", "refreshTokenExpiresAt", "sessionId", "user"],
            properties);
        Assert.StartsWith("rt_", body.GetProperty("refreshToken").GetString(), StringComparison.Ordinal);

        var accessToken = body.GetProperty("accessToken").GetString()!;
        var userObj = body.GetProperty("user");
        Assert.Equal(email, userObj.GetProperty("email").GetString());
        Assert.Equal("en", userObj.GetProperty("uiLanguage").GetString());
        Assert.Equal("system", userObj.GetProperty("uiTheme").GetString());

        await using (var db = database.CreateContext())
        {
            var user = await db.Users.AsNoTracking().SingleAsync(u => u.Email == email, Ct);
            Assert.Equal(BaseTime, user.EmailVerifiedAt);
            Assert.Equal(UiLanguage.En, user.UiLanguage);
            Assert.NotNull(user.PasswordHash);
            Assert.NotEqual(SafePassword, user.PasswordHash);
            Assert.False(string.IsNullOrWhiteSpace(user.SecurityStamp));

            var req = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
            Assert.Equal(BaseTime, req.UsedAt);
            Assert.True(req.CodeExpiresAt <= BaseTime);

            var sessionId = body.GetProperty("sessionId").GetGuid();
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
            Assert.Equal(IPAddress.Parse(ip), session.Ip);
            Assert.Equal("TestBrowser/1.0", session.UserAgent);
        }

        // Access token gọi được endpoint yêu cầu đăng nhập.
        using var client = host.Api.CreateBffClient(clientIp: ip);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var whoami = await client.GetAsync("/test/whoami", Ct);
        Assert.Equal(HttpStatusCode.OK, whoami.StatusCode);

        // Mở lại link đã dùng trả 410 link_expired.
        using var checkAgain = await GetLinkAsync(ip, creds.Token);
        await ProblemAssert.IsAsync(checkAgain, HttpStatusCode.Gone, "link_expired");

        AssertLogsDoNotContain(email, SafePassword, creds.Token, creds.Code, ip);
    }

    [Fact]
    public async Task TC130_GET_link_2_lan_khong_tieu_thu_co_ReferrerPolicy_va_hoan_tat_duoc()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");

        string snapshotBefore;
        await using (var db = database.CreateContext())
        {
            var before = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
            snapshotBefore = RowSnapshot(before);
        }

        for (var i = 0; i < 2; i++)
        {
            using var res = await GetLinkAsync(ip, creds.Token);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.True(res.Headers.TryGetValues("Referrer-Policy", out var refValues));
            Assert.Equal(["no-referrer"], refValues);

            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(SignupCrypto.MaskEmail(email), body.GetProperty("email").GetString());
            Assert.Equal(BaseTime.AddHours(24), body.GetProperty("expiresAt").GetDateTimeOffset());
        }

        await using (var db = database.CreateContext())
        {
            var after = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
            Assert.Equal(snapshotBefore, RowSnapshot(after));
            Assert.Null(after.UsedAt);
        }

        using var completeRes = await PostCompleteAsync(ip, linkToken: creds.Token, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, completeRes.StatusCode);

        AssertLogsDoNotContain(email, SafePassword, creds.Token, creds.Code, ip);
    }

    [Theory]
    [InlineData("loc@example.com", "lo***@example.com")]
    [InlineData("nguyen@example.com", "ng***@example.com")]
    [InlineData("ab@example.com", "a***@example.com")]
    [InlineData("a@example.com", "a***@example.com")]
    public void MaskEmail_che_dung_mau_spec(string input, string expected) =>
        Assert.Equal(expected, SignupCrypto.MaskEmail(input));

    [Fact]
    public async Task TC150_Gui_lai_co_L1_L2_kiem_L1_hoan_tat_L1_kiem_L2_409_kiem_lai_L1_410()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var l1 = await RequestAndDispatchAsync(email, ip, "vi");
        host.Clock.Advance(TimeSpan.FromMinutes(2));
        var l2 = await RequestAndDispatchAsync(email, ip, "vi");

        using (var checkL1 = await GetLinkAsync(ip, l1.Token))
        {
            Assert.Equal(HttpStatusCode.OK, checkL1.StatusCode);
        }

        using (var completeL1 = await PostCompleteAsync(ip, linkToken: l1.Token, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, completeL1.StatusCode);
        }

        using (var checkL2 = await GetLinkAsync(ip, l2.Token))
        {
            await ProblemAssert.IsAsync(checkL2, HttpStatusCode.Conflict, "already_registered");
        }

        using (var checkL1Again = await GetLinkAsync(ip, l1.Token))
        {
            await ProblemAssert.IsAsync(checkL1Again, HttpStatusCode.Gone, "link_expired");
        }

        // Hoàn tất bằng L2 cũng trả 409, không lỗi 500.
        using var completeL2 = await PostCompleteAsync(ip, linkToken: l2.Token, password: SafePassword);
        await ProblemAssert.IsAsync(completeL2, HttpStatusCode.Conflict, "already_registered");
    }

    [Fact]
    public async Task TC104_Hoan_tat_bang_L1_va_L2_cung_luc_dung_1_lan_201_va_1_lan_409()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var l1 = await RequestAndDispatchAsync(email, ip, "vi");
        host.Clock.Advance(TimeSpan.FromMinutes(2));
        var l2 = await RequestAndDispatchAsync(email, ip, "vi");

        var slotLockKey = SignupCrypto.AdvisoryLockKey(SignupCompleteService.SlotLockScope, "global");
        var interceptor = new LockWaitInterceptor(database.ApiConnectionString, slotLockKey, "COUNT(*)");
        await using var raceApi = CreateCustomHost(interceptor);

        using var c1 = raceApi.CreateBffClient(clientIp: ip);
        using var c2 = raceApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());

        interceptor.Armed = true;
        var t1 = c1.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = l1.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
        var t2 = c2.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = l2.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
        var responses = await Task.WhenAll(t1, t2);

        try
        {
            Assert.True(interceptor.ObservedLockWait);
            var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
            Assert.Equal([HttpStatusCode.Created, HttpStatusCode.Conflict], statuses);

            var conflict = responses.Single(r => r.StatusCode == HttpStatusCode.Conflict);
            await ProblemAssert.IsAsync(conflict, HttpStatusCode.Conflict, "already_registered");

            await using var db = database.CreateContext();
            Assert.Equal(1, await db.Users.AsNoTracking().CountAsync(u => u.Email == email, Ct));
        }
        finally
        {
            foreach (var r in responses)
            {
                r.Dispose();
            }
        }
    }

    [Fact]
    public async Task Loi_khi_tao_phien_thi_khong_tao_tai_khoan_va_link_dung_lai_duoc()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");

        await using (var failingApi = CreateCustomHost(new FailSessionInsertInterceptor()))
        {
            using var client = failingApi.CreateBffClient(clientIp: ip);
            using var failed = await client.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
            await ProblemAssert.IsAsync(failed, HttpStatusCode.InternalServerError, "internal_error");
        }

        await using (var db = database.CreateContext())
        {
            Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == email, Ct));
            Assert.Null((await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct)).UsedAt);
        }

        using var retryClient = host.Api.CreateBffClient(clientIp: ip);
        using var retry = await retryClient.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
        Assert.Equal(HttpStatusCode.Created, retry.StatusCode);
    }

    [Fact]
    public async Task Da_du_cho_va_email_da_co_tai_khoan_thi_tra_403_khong_lo_409_con_cho_thi_409()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");
        int userCount;
        await using (var db = database.CreateContext())
        {
            // Link thứ hai của cùng email đã hoàn tất trước (BR-39): email này đã có tài khoản.
            db.Users.Add(new User { Email = email, EmailVerifiedAt = BaseTime, DisplayName = DefaultDisplayName, SecurityStamp = "s", CreatedAt = BaseTime, UpdatedAt = BaseTime });
            await db.SaveChangesAsync(Ct);
            userCount = await db.Users.CountAsync(Ct);
        }

        // Lộc chốt 22/12/2026: đã đủ chỗ thì kiểm 403 trước, không cho biết email đã có tài khoản.
        await using (var fullApi = CreateCustomHost(maxAccounts: userCount))
        {
            using var client = fullApi.CreateBffClient(clientIp: ip);
            using var closed = await client.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
            await ProblemAssert.IsAsync(closed, HttpStatusCode.Forbidden, "signup_closed");
        }

        using var openClient = host.Api.CreateBffClient(clientIp: ip);
        using var exists = await openClient.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
        await ProblemAssert.IsAsync(exists, HttpStatusCode.Conflict, "already_registered");
    }

    private sealed class FailSessionInsertInterceptor : DbCommandInterceptor
    {
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            ThrowIfSessionInsert(command);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            ThrowIfSessionInsert(command);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private static void ThrowIfSessionInsert(DbCommand command)
        {
            if (command.CommandText.Contains("INSERT INTO sessions", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Giả lập lỗi khi tạo phiên.");
            }
        }
    }

    [Fact]
    public async Task Bat_vi_pham_unique_users_email_khi_SaveChanges_tra_409_khong_500()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");

        var interceptor = new InsertDuplicateUserBeforeSaveInterceptor(database.ApiConnectionString, email);
        await using var raceApi = CreateCustomHost(interceptor);
        using var client = raceApi.CreateBffClient(clientIp: ip);

        using var res = await client.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct);
        Assert.True(interceptor.Inserted);
        await ProblemAssert.IsAsync(res, HttpStatusCode.Conflict, "already_registered");
    }

    [Fact]
    public async Task Hai_request_hoan_tat_cung_1_link_song_song_1_lan_201_va_1_lan_410()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");

        using var c1 = host.Api.CreateBffClient(clientIp: ip);
        using var c2 = host.Api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());

        var responses = await Task.WhenAll(
            c1.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct),
            c2.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = creds.Token, displayName = DefaultDisplayName, password = SafePassword }, Ct));

        try
        {
            var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
            Assert.Equal([HttpStatusCode.Created, HttpStatusCode.Gone], statuses);
            await ProblemAssert.IsAsync(responses.Single(r => r.StatusCode == HttpStatusCode.Gone), HttpStatusCode.Gone, "link_expired");
        }
        finally
        {
            foreach (var r in responses)
            {
                r.Dispose();
            }
        }
    }

    [Fact]
    public async Task TC78_Va_Bien_han_ma_15_phut_va_han_link_24_gio()
    {
        // Biên mã 14:59 (được), 15:00 (410), 15:01 (410).
        var e1 = NewEmail();
        var c1 = await RequestAndDispatchAsync(e1, TestIpGenerator.NextIpv4(), "vi");
        host.Clock.SetUtcNow(BaseTime.AddMinutes(14).AddSeconds(59));
        using (var ok = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), e1, c1.Code))
        {
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        }

        var e2 = NewEmail();
        var c2 = await RequestAndDispatchAsync(e2, TestIpGenerator.NextIpv4(), "vi");
        host.Clock.SetUtcNow(c2.SentAt.AddMinutes(15));
        using (var atExact = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), e2, c2.Code))
        {
            await ProblemAssert.IsAsync(atExact, HttpStatusCode.Gone, "link_expired");
        }

        host.Clock.SetUtcNow(c2.SentAt.AddMinutes(15).AddSeconds(1));
        using (var after = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), e2, c2.Code))
        {
            await ProblemAssert.IsAsync(after, HttpStatusCode.Gone, "link_expired");
        }

        // Lúc 15:01 link vẫn 200.
        using (var linkStillOk = await GetLinkAsync(TestIpGenerator.NextIpv4(), c2.Token))
        {
            Assert.Equal(HttpStatusCode.OK, linkStillOk.StatusCode);
        }

        // Biên link 23:59:59 (200), 24:00:00 (410), 24:00:01 (410).
        host.Clock.SetUtcNow(c2.SentAt.AddHours(23).AddMinutes(59).AddSeconds(59));
        using (var linkBefore = await GetLinkAsync(TestIpGenerator.NextIpv4(), c2.Token))
        {
            Assert.Equal(HttpStatusCode.OK, linkBefore.StatusCode);
        }

        host.Clock.SetUtcNow(c2.SentAt.AddHours(24));
        using (var linkExact = await GetLinkAsync(TestIpGenerator.NextIpv4(), c2.Token))
        {
            await ProblemAssert.IsAsync(linkExact, HttpStatusCode.Gone, "link_expired");
        }

        host.Clock.SetUtcNow(c2.SentAt.AddHours(24).AddSeconds(1));
        using (var linkAfter = await GetLinkAsync(TestIpGenerator.NextIpv4(), c2.Token))
        {
            await ProblemAssert.IsAsync(linkAfter, HttpStatusCode.Gone, "link_expired");
        }

        await using var db = database.CreateContext();
        Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == e2, Ct));
    }

    [Fact]
    public async Task TC113_Dung_ma_doi_ve_hoan_tat_va_sai_5_lan_khoa_15_phut_nhung_link_van_dung_duoc()
    {
        // a) Đúng mã -> hoàn tất bằng vé.
        var okEmail = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var okCreds = await RequestAndDispatchAsync(okEmail, ip, "vi");

        using var verifyOk = await PostVerifyCodeAsync(ip, okEmail, okCreds.Code);
        Assert.Equal(HttpStatusCode.OK, verifyOk.StatusCode);
        var verifyBody = await verifyOk.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var completionToken = verifyBody.GetProperty("completionToken").GetString()!;
        Assert.StartsWith("ct_", completionToken, StringComparison.Ordinal);
        Assert.Equal(BaseTime.AddMinutes(15), verifyBody.GetProperty("expiresAt").GetDateTimeOffset());

        using var completeOk = await PostCompleteAsync(ip, completionToken: completionToken, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, completeOk.StatusCode);

        // b) Sai 5 lần -> 400 attemptsLeft 4..1, lần 5 là 423 retryAfterSeconds=900, mã đúng sau đó 423, link vẫn 201.
        var failEmail = NewEmail();
        var failIp = TestIpGenerator.NextIpv4();
        var failCreds = await RequestAndDispatchAsync(failEmail, failIp, "vi");
        var wrongCode = DifferentCode(failCreds.Code);

        for (var i = 1; i <= 4; i++)
        {
            using var wrongRes = await PostVerifyCodeAsync(failIp, failEmail, wrongCode);
            var err = await ProblemAssert.IsAsync(wrongRes, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(5 - i, err.GetProperty("attemptsLeft").GetInt32());
        }

        using (var fifth = await PostVerifyCodeAsync(failIp, failEmail, wrongCode))
        {
            var err = await ProblemAssert.IsAsync(fifth, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, err.GetProperty("retryAfterSeconds").GetInt32());
        }

        using (var rightAfterLock = await PostVerifyCodeAsync(failIp, failEmail, failCreds.Code))
        {
            var err = await ProblemAssert.IsAsync(rightAfterLock, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, err.GetProperty("retryAfterSeconds").GetInt32());
        }

        using var completeByLink = await PostCompleteAsync(failIp, linkToken: failCreds.Token, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, completeByLink.StatusCode);

        AssertLogsDoNotContain(okEmail, SafePassword, okCreds.Token, okCreds.Code, completionToken, ip);
    }

    [Fact]
    public async Task TC129_a_b_Ma_cu_tinh_sai_gui_lai_chep_khoa_va_con_khoa_truoc_15_phut()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var c1 = await RequestAndDispatchAsync(email, ip, "vi");
        var wrong1 = DifferentCode(c1.Code);

        // Sai 3 lần.
        for (var i = 1; i <= 3; i++)
        {
            using var res = await PostVerifyCodeAsync(ip, email, wrong1);
            var err = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(5 - i, err.GetProperty("attemptsLeft").GetInt32());
        }

        // Gửi lại.
        host.Clock.Advance(TimeSpan.FromMinutes(2));
        var c2 = await RequestAndDispatchAsync(email, ip, "vi");

        // a) Gõ mã cũ (tính lần sai 4), gõ sai mã mới (lần sai 5 -> hủy mã, khóa 15 phút).
        using (var oldCodeRes = await PostVerifyCodeAsync(ip, email, c1.Code))
        {
            var err = await ProblemAssert.IsAsync(oldCodeRes, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(1, err.GetProperty("attemptsLeft").GetInt32());
        }

        var lockedAt = host.Clock.GetUtcNow();
        using (var fifthRes = await PostVerifyCodeAsync(ip, email, DifferentCode(c2.Code)))
        {
            var err = await ProblemAssert.IsAsync(fifthRes, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, err.GetProperty("retryAfterSeconds").GetInt32());
        }

        // b) Ngay sau (a): gửi lại, gõ mã mới đúng vẫn bị 423 (khóa chép sang yêu cầu mới).
        host.Clock.Advance(TimeSpan.FromSeconds(10));
        var c3 = await RequestAndDispatchAsync(email, ip, "vi");
        using (var rightWhileLocked = await PostVerifyCodeAsync(ip, email, c3.Code))
        {
            var err = await ProblemAssert.IsAsync(rightWhileLocked, HttpStatusCode.Locked, "locked");
            Assert.Equal(890, err.GetProperty("retryAfterSeconds").GetInt32());
        }

        // Biên t−1s: vẫn 423.
        var unlockAt = lockedAt.AddMinutes(15);
        host.Clock.SetUtcNow(unlockAt.AddSeconds(-1));
        using (var beforeUnlock = await PostVerifyCodeAsync(ip, email, c3.Code))
        {
            var err = await ProblemAssert.IsAsync(beforeUnlock, HttpStatusCode.Locked, "locked");
            Assert.Equal(1, err.GetProperty("retryAfterSeconds").GetInt32());
        }
    }

    // Tách khỏi test a-b: email đó đã nhận 3 email trong giờ (BR-24) nên không gửi thêm được ở mốc 15 phút.
    [Fact]
    public async Task TC129_c_Dung_moc_het_khoa_15_phut_mo_khoa_va_bo_dem_ve_0()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var c1 = await RequestAndDispatchAsync(email, ip, "vi");

        for (var i = 1; i <= 4; i++)
        {
            using var wrong = await PostVerifyCodeAsync(ip, email, DifferentCode(c1.Code));
            await ProblemAssert.IsAsync(wrong, HttpStatusCode.BadRequest, "invalid_code");
        }

        var lockedAt = host.Clock.GetUtcNow();
        using (var fifth = await PostVerifyCodeAsync(ip, email, DifferentCode(c1.Code)))
        {
            await ProblemAssert.IsAsync(fifth, HttpStatusCode.Locked, "locked");
        }

        // Đúng mốc t = lúc khóa + 15 phút: gửi lại được, gõ sai 1 lần thấy bộ đếm đã về 0 (còn 4 lần).
        var unlockAt = lockedAt.AddMinutes(15);
        host.Clock.SetUtcNow(unlockAt);
        var c2 = await RequestAndDispatchAsync(email, ip, "vi");
        using (var atUnlockWrong = await PostVerifyCodeAsync(ip, email, DifferentCode(c2.Code)))
        {
            var err = await ProblemAssert.IsAsync(atUnlockWrong, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(4, err.GetProperty("attemptsLeft").GetInt32());
        }

        // t+1s: mã mới gõ đúng -> 200.
        host.Clock.SetUtcNow(unlockAt.AddSeconds(1));
        using var afterUnlock = await PostVerifyCodeAsync(ip, email, c2.Code);
        Assert.Equal(HttpStatusCode.OK, afterUnlock.StatusCode);
    }

    [Fact]
    public async Task TC129_d_20_lan_sai_song_song_chi_tinh_dung_5_lan_va_DB_chi_luu_HMAC()
    {
        var email = NewEmail();
        var creds = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        var wrongCode = DifferentCode(creds.Code);

        var tasks = Enumerable.Range(0, 20)
            .Select(_ => PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, wrongCode))
            .ToArray();
        var responses = await Task.WhenAll(tasks);

        try
        {
            var invalid = responses.Where(r => r.StatusCode == HttpStatusCode.BadRequest).ToList();
            var locked = responses.Where(r => r.StatusCode == HttpStatusCode.Locked).ToList();
            Assert.Equal(4, invalid.Count);
            Assert.Equal(16, locked.Count);

            var leftValues = new List<int>();
            foreach (var res in invalid)
            {
                var err = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "invalid_code");
                leftValues.Add(err.GetProperty("attemptsLeft").GetInt32());
            }

            Assert.Equal([1, 2, 3, 4], leftValues.Order().ToArray());

            await using var db = database.CreateContext();
            var row = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
            Assert.Equal((short)5, row.CodeAttempts);
            Assert.Equal((short)5, row.CodeFails24h);
            Assert.Equal(BaseTime.AddMinutes(15), row.CodeLockedUntil);
            Assert.Equal(SignupCrypto.HashCode(host.HmacKeyBytes, row.Id, creds.Code), row.CodeHash);
            Assert.DoesNotContain(creds.Code, Convert.ToHexString(row.CodeHash), StringComparison.Ordinal);
        }
        finally
        {
            foreach (var r in responses)
            {
                r.Dispose();
            }
        }
    }

    [Fact]
    public async Task TC129_e_Sai_10_lan_trong_24_gio_khoa_24_gio_va_bien_cua_so_24_gio()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var c1 = await RequestAndDispatchAsync(email, ip, "vi");

        // 5 lần sai -> khóa 15 phút.
        for (var i = 1; i <= 5; i++)
        {
            using var r = await PostVerifyCodeAsync(ip, email, DifferentCode(c1.Code));
            Assert.Equal(i < 5 ? HttpStatusCode.BadRequest : HttpStatusCode.Locked, r.StatusCode);
        }

        // Chờ 15 phút, gửi lại, sai thêm 4 lần (tổng 9).
        host.Clock.Advance(TimeSpan.FromMinutes(15));
        var c2 = await RequestAndDispatchAsync(email, ip, "vi");
        for (var i = 1; i <= 4; i++)
        {
            using var r = await PostVerifyCodeAsync(ip, email, DifferentCode(c2.Code));
            var err = await ProblemAssert.IsAsync(r, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(5 - i, err.GetProperty("attemptsLeft").GetInt32());
        }

        // Biên cửa sổ 24 giờ: tới 23:59:59 từ lần sai đầu vẫn tính -> lần sai 10 khóa 24 giờ (86400 giây).
        host.Clock.SetUtcNow(BaseTime.AddHours(23).AddMinutes(59).AddSeconds(59));
        var c3 = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        var locked24hAt = host.Clock.GetUtcNow();
        using (var tenth = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, DifferentCode(c3.Code)))
        {
            var err = await ProblemAssert.IsAsync(tenth, HttpStatusCode.Locked, "locked");
            Assert.Equal(86400, err.GetProperty("retryAfterSeconds").GetInt32());
        }

        // Sau 15 phút, gửi lại, gõ mã đúng vẫn bị khóa 24 giờ.
        host.Clock.SetUtcNow(locked24hAt.AddMinutes(15));
        var c4 = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        using (var rightDuring24hLock = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, c4.Code))
        {
            Assert.Equal(HttpStatusCode.Locked, rightDuring24hLock.StatusCode);
        }

        // Link trong email vẫn hoàn tất được.
        using (var completeLink = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c4.Token, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, completeLink.StatusCode);
        }
    }

    [Fact]
    public async Task Bien_cua_so_24_gio_RecordCodeFailureSql_mo_moi_dung_moc_24h_khong_khoa_24h()
    {
        var email = NewEmail();
        var c1 = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        for (var i = 1; i <= 5; i++)
        {
            using var r = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, DifferentCode(c1.Code));
        }

        // Sai thêm 4 lần (tổng 9) lúc 23:59:00, rồi gửi lại lúc 23:59:50 để mã còn sống qua mốc 24:00:00.
        host.Clock.SetUtcNow(c1.SentAt.AddHours(23).AddMinutes(59));
        var c2 = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        for (var i = 1; i <= 4; i++)
        {
            using var r = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, DifferentCode(c2.Code));
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        }

        // Đúng mốc 24:00:00 từ lần sai đầu: RecordCodeFailureSql phải mở cửa sổ 24 giờ mới (code_fails_24h = 1).
        // code_attempts vẫn là 4 -> 5 nên chỉ khóa 15 phút (900s), KHÔNG khóa 24 giờ (86400s).
        host.Clock.SetUtcNow(c1.SentAt.AddHours(24));
        using var atWindowEnd = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, DifferentCode(c2.Code));
        var err = await ProblemAssert.IsAsync(atWindowEnd, HttpStatusCode.Locked, "locked");
        Assert.Equal(900, err.GetProperty("retryAfterSeconds").GetInt32());

        await using var db = database.CreateContext();
        var latest = await db.SignupRequests.AsNoTracking()
            .Where(x => x.Email == email)
            .OrderByDescending(x => x.CreatedAt)
            .FirstAsync(Ct);
        Assert.Equal((short)1, latest.CodeFails24h);
        Assert.Equal(c1.SentAt.AddHours(24), latest.CodeFailsSince);
        Assert.Equal(c1.SentAt.AddHours(24).AddMinutes(15), latest.CodeLockedUntil);
    }

    [Fact]
    public async Task TC147_Email_da_co_va_email_moi_nhan_cung_chuoi_phan_hoi_khi_nhap_ma_sai()
    {
        var existingUser = await database.AddUserAsync(Ct);
        var newEmail = NewEmail();

        await PostSignupAndDispatchAsync(existingUser.Email, TestIpGenerator.NextIpv4());
        await PostSignupAndDispatchAsync(newEmail, TestIpGenerator.NextIpv4());

        var existingResponses = new List<string>();
        var newResponses = new List<string>();
        for (var i = 0; i < 6; i++)
        {
            using var r1 = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), existingUser.Email, "123456");
            using var r2 = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), newEmail, "123456");
            Assert.Equal(r2.StatusCode, r1.StatusCode);
            existingResponses.Add(StripTraceId(await r1.Content.ReadAsStringAsync(Ct)));
            newResponses.Add(StripTraceId(await r2.Content.ReadAsStringAsync(Ct)));
        }

        Assert.Equal(newResponses, existingResponses);
    }

    [Fact]
    public async Task TC148_Ve_dat_mat_khau_15_phut_tu_luc_dung_ma_dung_mot_lan_va_DB_khong_luu_goc()
    {
        // a) Đúng mã ở phút 14:50, hoàn tất ở phút 20:00 -> 201.
        var e1 = NewEmail();
        var c1 = await RequestAndDispatchAsync(e1, TestIpGenerator.NextIpv4(), "vi");
        host.Clock.SetUtcNow(c1.SentAt.AddMinutes(14).AddSeconds(50));
        string ct1;
        using (var v1 = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), e1, c1.Code))
        {
            Assert.Equal(HttpStatusCode.OK, v1.StatusCode);
            ct1 = (await v1.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("completionToken").GetString()!;
        }

        host.Clock.SetUtcNow(c1.SentAt.AddMinutes(20));
        using (var done1 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ct1, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, done1.StatusCode);
        }

        // c) Gõ lại mã đã dùng -> 410.
        using (var reuseCode = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), e1, c1.Code))
        {
            await ProblemAssert.IsAsync(reuseCode, HttpStatusCode.Gone, "link_expired");
        }

        // d) Dùng lại vé đã tạo tài khoản -> 410.
        using (var reuseTicket = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ct1, password: SafePassword))
        {
            await ProblemAssert.IsAsync(reuseTicket, HttpStatusCode.Gone, "link_expired");
        }

        // e) DB không chứa mã hay vé gốc.
        await using (var db = database.CreateContext())
        {
            var row = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == e1, Ct);
            Assert.Equal(SignupCrypto.HashToken(ct1), row.CompletionTokenHash);
            Assert.DoesNotContain(ct1, Convert.ToHexString(row.CompletionTokenHash!), StringComparison.Ordinal);
        }

        // b) Biên hạn vé: t−1s (201), t (410), t+1s (410).
        var eBefore = NewEmail();
        var cBefore = await RequestAndDispatchAsync(eBefore, TestIpGenerator.NextIpv4(), "vi");
        var verifiedAt = host.Clock.GetUtcNow();
        var ctBefore = await VerifyAndGetTokenAsync(eBefore, cBefore.Code);
        host.Clock.SetUtcNow(verifiedAt.AddMinutes(15).AddSeconds(-1));
        using (var ok = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctBefore, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, ok.StatusCode);
        }

        var eExact = NewEmail();
        var cExact = await RequestAndDispatchAsync(eExact, TestIpGenerator.NextIpv4(), "vi");
        var verifiedAt2 = host.Clock.GetUtcNow();
        var ctExact = await VerifyAndGetTokenAsync(eExact, cExact.Code);
        host.Clock.SetUtcNow(verifiedAt2.AddMinutes(15));
        using (var atT = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctExact, password: SafePassword))
        {
            await ProblemAssert.IsAsync(atT, HttpStatusCode.Gone, "link_expired");
        }

        host.Clock.SetUtcNow(verifiedAt2.AddMinutes(15).AddSeconds(1));
        using (var afterT = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctExact, password: SafePassword))
        {
            await ProblemAssert.IsAsync(afterT, HttpStatusCode.Gone, "link_expired");
        }
    }

    [Fact]
    public async Task Hai_request_go_dung_ma_cung_luc_chi_1_ve_200_ben_kia_410()
    {
        var email = NewEmail();
        var creds = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");

        var responses = await Task.WhenAll(
            PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, creds.Code),
            PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, creds.Code));

        try
        {
            var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
            Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Gone], statuses);
            await ProblemAssert.IsAsync(responses.Single(r => r.StatusCode == HttpStatusCode.Gone), HttpStatusCode.Gone, "link_expired");
        }
        finally
        {
            foreach (var r in responses)
            {
                r.Dispose();
            }
        }
    }

    [Fact]
    public async Task TC152_Mat_khau_7_129_bi_400_link_chua_dung_8_va_128_duoc_201()
    {
        var e1 = NewEmail();
        var c1 = await RequestAndDispatchAsync(e1, TestIpGenerator.NextIpv4(), "vi");

        using (var tooShort = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c1.Token, password: new string('a', 7)))
        {
            var err = await ProblemAssert.IsAsync(tooShort, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("password", out _));
        }

        using (var tooLong = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c1.Token, password: new string('a', 129)))
        {
            var err = await ProblemAssert.IsAsync(tooLong, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("password", out _));
        }

        // Link chưa bị tiêu thụ -> đặt 8 ký tự vẫn thành công.
        using (var minOk = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c1.Token, password: new string('a', 8)))
        {
            Assert.Equal(HttpStatusCode.Created, minOk.StatusCode);
        }

        var e2 = NewEmail();
        var c2 = await RequestAndDispatchAsync(e2, TestIpGenerator.NextIpv4(), "vi");
        using var maxOk = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c2.Token, password: new string('b', 128));
        Assert.Equal(HttpStatusCode.Created, maxOk.StatusCode);
    }

    [Theory]
    [InlineData("sg_x", "ct_y")]
    [InlineData(null, null)]
    [InlineData("", "")]
    [InlineData("   ", null)]
    public async Task Gui_ca_hai_hoac_khong_gui_token_tra_400_validation_failed(string? linkToken, string? completionToken)
    {
        using var res = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: linkToken, completionToken: completionToken, password: SafePassword);
        var err = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(err.GetProperty("errors").TryGetProperty("linkToken", out _));
    }

    [Theory]
    [InlineData("12345")]
    [InlineData("1234567")]
    [InlineData("٤٤٤٤٤٤")]
    [InlineData(" 123456")]
    [InlineData("123456 ")]
    public async Task Nhap_ma_sai_dang_tra_400_khong_tinh_lan_sai(string badCode)
    {
        var email = NewEmail();
        await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");

        using var res = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, badCode);
        var err = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(err.GetProperty("errors").TryGetProperty("code", out _));

        await using var db = database.CreateContext();
        var row = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
        Assert.Equal((short)0, row.CodeAttempts);
    }

    [Fact]
    public async Task TC04_Mat_khau_lo_tra_400_password_pwned_va_link_chua_bi_dung()
    {
        var email = NewEmail();
        var creds = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");
        host.Hibp.SetPwned("Password123");

        using (var pwnedRes = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: creds.Token, password: "Password123"))
        {
            await ProblemAssert.IsAsync(pwnedRes, HttpStatusCode.BadRequest, "password_pwned");
        }

        host.Hibp.Reset();
        using var okRes = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: creds.Token, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, okRes.StatusCode);
    }

    [Fact]
    public async Task TC04b_HIBP_loi_500_va_qua_3_giay_van_201_co_log_canh_bao()
    {
        var email1 = NewEmail();
        var creds1 = await RequestAndDispatchAsync(email1, TestIpGenerator.NextIpv4(), "vi");
        host.Hibp.SetStatusCode(HttpStatusCode.InternalServerError);

        using (var res1 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: creds1.Token, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
        }

        Assert.Contains(host.Logs.Lines, line => line.Contains("Warning", StringComparison.Ordinal) && line.Contains("HTTP 500", StringComparison.Ordinal));

        var email2 = NewEmail();
        var creds2 = await RequestAndDispatchAsync(email2, TestIpGenerator.NextIpv4(), "vi");
        host.Hibp.SetHangForever();

        using (var res2 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: creds2.Token, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, res2.StatusCode);
        }

        Assert.Contains(host.Logs.Lines, line => line.Contains("Warning", StringComparison.Ordinal) && line.Contains("HIBP quá thời gian chờ", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC95_Buoc3_Toi_da_3_da_co_2_hai_nguoi_hoan_tat_song_song_1_lan_201_1_lan_403()
    {
        var separateConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var slotLockKey = SignupCrypto.AdvisoryLockKey(SignupCompleteService.SlotLockScope, "global");
            var interceptor = new LockWaitInterceptor(separateConn, slotLockKey, "COUNT(*)");
            var clock = new FakeTimeProvider(BaseTime);
            var sender = new SignupTests.RecordingEmailSender();

            await using var api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
                builder.UseSetting("Auth:CodeHmacKey", ApiFactory.GenerateTestCodeHmacKey());
                builder.UseSetting("App:PublicUrl", PublicUrl);
                builder.UseSetting("Signup:MaxAccounts", "3");
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", separateConn);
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
                    services.AddSingleton<TimeProvider>(clock);
                    services.RemoveAll<ITurnstileVerifier>();
                    services.AddSingleton<ITurnstileVerifier>(new PassAllTurnstile());
                    services.RemoveAll<IPwnedPasswordChecker>();
                    services.AddSingleton<IPwnedPasswordChecker>(new SafeHibp());
                    services.RemoveAll<IEmailSender>();
                    services.AddSingleton<IEmailSender>(sender);
                    services.ConfigureDbContext<LearnOpsDbContext>(options => options.AddInterceptors(interceptor));
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                });
            });

            // Tạo sẵn 2 user (MaxAccounts - 1 = 2 -> người thứ 3 được, người thứ 4 bị 403).
            await using (var db = DatabaseFixture.CreateContext(separateConn))
            {
                for (var i = 0; i < 2; i++)
                {
                    db.Users.Add(new User
                    {
                        Email = NewEmail(),
                        EmailVerifiedAt = BaseTime,
                        DisplayName = DefaultDisplayName,
                        SecurityStamp = "s",
                        CreatedAt = BaseTime,
                        UpdatedAt = BaseTime,
                    });
                }

                await db.SaveChangesAsync(Ct);
            }

            var e1 = NewEmail();
            var e2 = NewEmail();
            using var setupClient = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            using (var r1 = await setupClient.PostAsJsonAsync("/api/auth/signup", new { email = e1, turnstileToken = "ok", language = "vi" }, Ct))
            {
                Assert.Equal(HttpStatusCode.Accepted, r1.StatusCode);
            }

            using var setupClient2 = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            using (var r2 = await setupClient2.PostAsJsonAsync("/api/auth/signup", new { email = e2, turnstileToken = "ok", language = "vi" }, Ct))
            {
                Assert.Equal(HttpStatusCode.Accepted, r2.StatusCode);
            }

            await api.Services.GetRequiredService<EmailDispatcher>().DispatchDueAsync(Ct);
            var t1Token = ExtractToken(sender.Sent.Single(x => x.Message.To == e1).Message.Text);
            var t2Token = ExtractToken(sender.Sent.Single(x => x.Message.To == e2).Message.Text);

            using var c1 = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            using var c2 = api.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            interceptor.Armed = true;
            var responses = await Task.WhenAll(
                c1.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = t1Token, displayName = DefaultDisplayName, password = SafePassword }, Ct),
                c2.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = t2Token, displayName = DefaultDisplayName, password = SafePassword }, Ct));

            try
            {
                Assert.True(interceptor.ObservedLockWait);
                var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
                Assert.Equal([HttpStatusCode.Created, HttpStatusCode.Forbidden], statuses);
                await ProblemAssert.IsAsync(responses.Single(r => r.StatusCode == HttpStatusCode.Forbidden), HttpStatusCode.Forbidden, "signup_closed");

                await using var db = DatabaseFixture.CreateContext(separateConn);
                Assert.Equal(3, await db.Users.AsNoTracking().CountAsync(Ct));
            }
            finally
            {
                foreach (var r in responses)
                {
                    r.Dispose();
                }
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(separateConn);
        }
    }

    [Fact]
    public async Task TC151_Gioi_han_30_lan_phut_tron_3_API_lan_31_tra_429_IP_khac_binh_thuong()
    {
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();

        for (var i = 0; i < 30; i++)
        {
            using var res = (i % 3) switch
            {
                0 => await GetLinkAsync(ip1, $"sg_missing_{i}"),
                1 => await PostVerifyCodeAsync(ip1, NewEmail(), "123456"),
                _ => await PostCompleteAsync(ip1, linkToken: $"sg_missing_{i}", password: SafePassword),
            };
            Assert.Equal(HttpStatusCode.Gone, res.StatusCode);
        }

        using var blocked = await GetLinkAsync(ip1, "sg_over_limit");
        var err = await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.InRange(blocked.Headers.RetryAfter!.Delta!.Value.TotalSeconds, 1, 60);
        Assert.InRange(err.GetProperty("retryAfterSeconds").GetInt32(), 1, 60);

        using var otherIp = await GetLinkAsync(ip2, "sg_other_ip");
        Assert.Equal(HttpStatusCode.Gone, otherIp.StatusCode);
    }

    [Fact]
    public async Task TC161_GET_link_log_che_token_thanh_sao_va_khong_lo_token_o_bat_ky_dong_nao()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");

        using var res = await GetLinkAsync(ip, creds.Token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var lines = host.Logs.Lines.ToList();
        Assert.Contains(lines, line => line.Contains("/api/auth/signup/links/***", StringComparison.Ordinal));
        Assert.All(lines, line => Assert.DoesNotContain(creds.Token, line, StringComparison.Ordinal));
    }

    [Fact]
    public async Task Thieu_IP_tren_ca_3_endpoint_tra_500_internal_error()
    {
        using var client = host.Api.CreateBffClient();

        using var r1 = await client.GetAsync("/api/auth/signup/links/sg_test", Ct);
        await ProblemAssert.IsAsync(r1, HttpStatusCode.InternalServerError, "internal_error");

        using var r2 = await client.PostAsJsonAsync("/api/auth/signup/verify-code", new { email = NewEmail(), code = "123456" }, Ct);
        await ProblemAssert.IsAsync(r2, HttpStatusCode.InternalServerError, "internal_error");

        using var r3 = await client.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = "sg_test", displayName = DefaultDisplayName, password = SafePassword }, Ct);
        await ProblemAssert.IsAsync(r3, HttpStatusCode.InternalServerError, "internal_error");
    }

    [Fact]
    public async Task Complete_voi_IPv4_mapped_IPv6_luu_session_IPv4()
    {
        var email = NewEmail();
        var ipv4 = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ipv4, "vi");

        using var res = await PostCompleteAsync($"::ffff:{ipv4}", linkToken: creds.Token, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var sessionId = (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
        Assert.Equal(IPAddress.Parse(ipv4), session.Ip);
    }

    [Fact]
    public async Task CheckLink_token_rong_va_bien_do_dai_200_201()
    {
        var token200 = $"sg_{Guid.NewGuid():N}{new string('a', SignupPolicy.MaxTokenInputLength - 35)}";
        var token201 = $"sg_{Guid.NewGuid():N}{new string('b', SignupPolicy.MaxTokenInputLength - 34)}";
        Assert.Equal(SignupPolicy.MaxTokenInputLength, token200.Length);
        Assert.Equal(SignupPolicy.MaxTokenInputLength + 1, token201.Length);

        var email200 = NewEmail();
        var emptyRowId = Guid.CreateVersion7();
        await SeedSignupRequestAsync(id: emptyRowId, email: NewEmail(), tokenHash: SignupCrypto.HashToken(""));
        await SeedSignupRequestAsync(email: email200, tokenHash: SignupCrypto.HashToken(token200));
        await SeedSignupRequestAsync(email: NewEmail(), tokenHash: SignupCrypto.HashToken(token201));

        try
        {
            await using (var scope = host.Api.Services.CreateAsyncScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<SignupCompleteService>();
                var emptyResult = await service.CheckLinkAsync("", Ct);
                Assert.Equal(SignupLinkCheckFailureKind.LinkExpired, emptyResult.Failure);
            }

            using (var ok200 = await GetLinkAsync(TestIpGenerator.NextIpv4(), token200))
            {
                Assert.Equal(HttpStatusCode.OK, ok200.StatusCode);
                var body = await ok200.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(SignupCrypto.MaskEmail(email200), body.GetProperty("email").GetString());
            }

            using (var gone201 = await GetLinkAsync(TestIpGenerator.NextIpv4(), token201))
            {
                await ProblemAssert.IsAsync(gone201, HttpStatusCode.Gone, "link_expired");
            }
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.SignupRequests.Where(x => x.Id == emptyRowId).ExecuteDeleteAsync(Ct);
        }
    }

    [Fact]
    public async Task Complete_token_rong_va_bien_do_dai_200_201()
    {
        var token200 = $"sg_{Guid.NewGuid():N}{new string('a', SignupPolicy.MaxTokenInputLength - 35)}";
        var token201 = $"sg_{Guid.NewGuid():N}{new string('b', SignupPolicy.MaxTokenInputLength - 34)}";
        Assert.Equal(SignupPolicy.MaxTokenInputLength, token200.Length);
        Assert.Equal(SignupPolicy.MaxTokenInputLength + 1, token201.Length);

        var emptyRowId = Guid.CreateVersion7();
        await SeedSignupRequestAsync(
            id: emptyRowId,
            email: NewEmail(),
            completionTokenHash: SignupCrypto.HashToken(""),
            completionExpiresAt: BaseTime.AddMinutes(15));
        await SeedSignupRequestAsync(email: NewEmail(), tokenHash: SignupCrypto.HashToken(token200));
        await SeedSignupRequestAsync(email: NewEmail(), tokenHash: SignupCrypto.HashToken(token201));

        try
        {
            await using (var scope = host.Api.Services.CreateAsyncScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<SignupCompleteService>();
                var emptyResult = await service.CompleteAsync(null, "", DefaultDisplayName, SafePassword, null, IPAddress.Parse(TestIpGenerator.NextIpv4()), Ct);
                Assert.Equal(CompleteSignupFailureKind.LinkExpired, emptyResult.Failure);
            }

            using (var gone201 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: token201, password: SafePassword))
            {
                await ProblemAssert.IsAsync(gone201, HttpStatusCode.Gone, "link_expired");
            }

            using (var ok200 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: token200, password: SafePassword))
            {
                Assert.Equal(HttpStatusCode.Created, ok200.StatusCode);
            }
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.SignupRequests.Where(x => x.Id == emptyRowId).ExecuteDeleteAsync(Ct);
        }
    }

    [Fact]
    public async Task VerifyCode_hai_yeu_cau_cung_CreatedAt_chon_dong_Id_lon_hon()
    {
        var email = NewEmail();
        await SeedSignupRequestAsync(id: GuidWithLeadingHex('1'), email: email, code: "111111", createdAt: BaseTime);
        await SeedSignupRequestAsync(id: GuidWithLeadingHex('f'), email: email, code: "222222", createdAt: BaseTime);

        using var res = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, "222222");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    [Fact]
    public async Task VerifyCode_dung_moc_het_khoa_CodeLockedUntil_bang_now_ma_dung_200_va_ma_sai_400()
    {
        var emailWrong = NewEmail();
        await SeedSignupRequestAsync(
            email: emailWrong,
            code: "123456",
            codeExpiresAt: BaseTime.AddMinutes(10),
            codeLockedUntil: BaseTime,
            codeAttempts: 0);

        using (var wrongRes = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), emailWrong, "654321"))
        {
            var err = await ProblemAssert.IsAsync(wrongRes, HttpStatusCode.BadRequest, "invalid_code");
            Assert.Equal(4, err.GetProperty("attemptsLeft").GetInt32());
        }

        var emailRight = NewEmail();
        await SeedSignupRequestAsync(
            email: emailRight,
            code: "123456",
            codeExpiresAt: BaseTime.AddMinutes(10),
            codeLockedUntil: BaseTime,
            codeAttempts: 0);

        using var rightRes = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), emailRight, "123456");
        Assert.Equal(HttpStatusCode.OK, rightRes.StatusCode);
        var body = await rightRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.StartsWith("ct_", body.GetProperty("completionToken").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task VerifyCode_tra_410_som_khong_UPDATE_khi_het_han_hoac_da_doi_ve_hoac_da_dung()
    {
        var emailExpired = NewEmail();
        await SeedSignupRequestAsync(email: emailExpired, code: "123456", codeExpiresAt: BaseTime);

        var emailHasTicket = NewEmail();
        await SeedSignupRequestAsync(
            email: emailHasTicket,
            code: "123456",
            codeExpiresAt: BaseTime.AddMinutes(10),
            completionTokenHash: SignupCrypto.HashToken($"ct_{Guid.NewGuid():N}"),
            completionExpiresAt: BaseTime.AddMinutes(15));

        var emailUsed = NewEmail();
        await SeedSignupRequestAsync(
            email: emailUsed,
            code: "123456",
            codeExpiresAt: BaseTime.AddMinutes(10),
            usedAt: BaseTime.AddMinutes(-1));

        foreach (var email in new[] { emailExpired, emailHasTicket, emailUsed })
        {
            var counter = new SignupRequestUpdateCountingInterceptor();
            var result = await RunWithDirectServiceAsync(counter, s => s.VerifyCodeAsync(email, "123456", Ct));
            Assert.Equal(VerifyCodeFailureKind.LinkExpired, result.Failure);
            Assert.Equal(0, counter.SignupRequestUpdateCount);
        }
    }

    [Fact]
    public async Task VerifyCode_tranh_chap_ma_vua_vo_hieu_dung_moc_now_va_giai_quyet_het_khoa_dung_moc_now()
    {
        var email1 = NewEmail();
        var id1 = Guid.CreateVersion7();
        await SeedSignupRequestAsync(id: id1, email: email1, code: "123456", codeExpiresAt: BaseTime.AddMinutes(10));

        var expireAtNowInterceptor = new BeforeSignupRequestUpdateInterceptor(async ct =>
        {
            await using var otherDb = database.CreateContext();
            await otherDb.SignupRequests
                .Where(x => x.Id == id1)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.CodeExpiresAt, BaseTime), ct);
        });
        var res1 = await RunWithDirectServiceAsync(expireAtNowInterceptor, s => s.VerifyCodeAsync(email1, "123456", Ct));
        Assert.True(expireAtNowInterceptor.Triggered);
        Assert.Equal(VerifyCodeFailureKind.LinkExpired, res1.Failure);

        var email2 = NewEmail();
        var id2 = Guid.CreateVersion7();
        await SeedSignupRequestAsync(
            id: id2,
            email: email2,
            code: "123456",
            codeExpiresAt: BaseTime.AddMinutes(10),
            codeLockedUntil: BaseTime);

        var markUsedInterceptor = new BeforeSignupRequestUpdateInterceptor(async ct =>
        {
            await using var otherDb = database.CreateContext();
            await otherDb.SignupRequests
                .Where(x => x.Id == id2)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, BaseTime), ct);
        });
        var res2 = await RunWithDirectServiceAsync(markUsedInterceptor, s => s.VerifyCodeAsync(email2, "123456", Ct));
        Assert.True(markUsedInterceptor.Triggered);
        Assert.Equal(VerifyCodeFailureKind.LinkExpired, res2.Failure);
    }

    [Fact]
    public async Task Complete_chuan_hoa_IP_goi_service_truc_tiep_IPv4_mapped_va_giu_nguyen_IPv6_thuan()
    {
        var emailIpv6 = NewEmail();
        var credsIpv6 = await RequestAndDispatchAsync(emailIpv6, TestIpGenerator.NextIpv4(), "vi");

        using (var resIpv6 = await PostCompleteAsync("2001:db8::42", linkToken: credsIpv6.Token, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, resIpv6.StatusCode);
            var sessionId = (await resIpv6.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

            await using var db = database.CreateContext();
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
            Assert.Equal(IPAddress.Parse("2001:db8::42"), session.Ip);
        }

        var emailMapped = NewEmail();
        var credsMapped = await RequestAndDispatchAsync(emailMapped, TestIpGenerator.NextIpv4(), "vi");

        CompleteSignupResult mappedResult;
        await using (var scope = host.Api.Services.CreateAsyncScope())
        {
            var service = scope.ServiceProvider.GetRequiredService<SignupCompleteService>();
            mappedResult = await service.CompleteAsync(
                credsMapped.Token,
                null,
                DefaultDisplayName,
                SafePassword,
                null,
                IPAddress.Parse("::ffff:10.9.8.7"),
                Ct);
        }

        Assert.Equal(CompleteSignupFailureKind.None, mappedResult.Failure);
        await using (var db = database.CreateContext())
        {
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == mappedResult.Response!.SessionId, Ct);
            Assert.Equal(IPAddress.Parse("10.9.8.7"), session.Ip);
            Assert.Equal(AddressFamily.InterNetwork, session.Ip!.AddressFamily);
        }
    }

    [Fact]
    public async Task Complete_het_han_link_hoac_ve_dung_moc_now_tra_410_truoc_kiem_mat_khau_lo()
    {
        host.Hibp.SetPwned("Password123");

        // Link hết hạn đúng mốc now (== ExpiresAt) -> 410 trước khi gọi HIBP.
        var e1 = NewEmail();
        var c1 = await RequestAndDispatchAsync(e1, TestIpGenerator.NextIpv4(), "vi");
        host.Clock.SetUtcNow(c1.SentAt.AddHours(24));
        using (var res1 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: c1.Token, password: "Password123"))
        {
            await ProblemAssert.IsAsync(res1, HttpStatusCode.Gone, "link_expired");
        }

        // Vé có CompletionExpiresAt == null (link vẫn còn hạn) -> 410 trước khi gọi HIBP.
        var nowNull = host.Clock.GetUtcNow();
        var ctNull = $"ct_{Guid.NewGuid():N}";
        await SeedSignupRequestAsync(
            email: NewEmail(),
            expiresAt: nowNull.AddHours(24),
            completionTokenHash: SignupCrypto.HashToken(ctNull),
            completionExpiresAt: null);
        using (var resNull = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctNull, password: "Password123"))
        {
            await ProblemAssert.IsAsync(resNull, HttpStatusCode.Gone, "link_expired");
        }

        // Vé hết hạn đúng mốc now (== CompletionExpiresAt) khi link vẫn còn hạn -> 410 trước khi gọi HIBP.
        var e2 = NewEmail();
        var c2 = await RequestAndDispatchAsync(e2, TestIpGenerator.NextIpv4(), "vi");
        var verifiedAt = host.Clock.GetUtcNow();
        var ct2 = await VerifyAndGetTokenAsync(e2, c2.Code);
        host.Clock.SetUtcNow(verifiedAt.AddMinutes(15));
        using (var res2 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ct2, password: "Password123"))
        {
            await ProblemAssert.IsAsync(res2, HttpStatusCode.Gone, "link_expired");
        }
    }

    [Fact]
    public async Task Complete_het_han_link_hoac_ve_trong_luc_goi_HIBP_tra_410_va_khong_tao_tai_khoan()
    {
        // Đổi txNow thành now trong ExecuteUpdateAsync đánh dấu used_at của SignupCompleteService.CompleteAsync thì đỏ.
        // a) Đường link: đồng hồ nhảy chạm đúng expires_at trong lúc gọi HIBP.
        var linkEmail = NewEmail();
        var linkCreds = await RequestAndDispatchAsync(linkEmail, TestIpGenerator.NextIpv4(), "vi");
        var linkExpiresAt = linkCreds.SentAt.AddHours(24);
        host.Clock.SetUtcNow(linkExpiresAt.AddSeconds(-1));
        var hibpBeforeLink = host.Hibp.CallCount;
        try
        {
            host.Hibp.SetOnRequest(() => host.Clock.SetUtcNow(linkExpiresAt));
            using var resLink = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: linkCreds.Token, password: SafePassword);
            await ProblemAssert.IsAsync(resLink, HttpStatusCode.Gone, "link_expired");
            Assert.Equal(hibpBeforeLink + 1, host.Hibp.CallCount);
        }
        finally
        {
            host.Hibp.Reset();
        }

        // b) Đường vé hoàn tất: đồng hồ nhảy chạm đúng completion_expires_at trong lúc gọi HIBP.
        var ticketEmail = NewEmail();
        var ticketCreds = await RequestAndDispatchAsync(ticketEmail, TestIpGenerator.NextIpv4(), "vi");
        var verifiedAt = host.Clock.GetUtcNow();
        var completionToken = await VerifyAndGetTokenAsync(ticketEmail, ticketCreds.Code);
        var ticketExpiresAt = verifiedAt.AddMinutes(15);
        host.Clock.SetUtcNow(ticketExpiresAt.AddSeconds(-1));
        var hibpBeforeTicket = host.Hibp.CallCount;
        try
        {
            host.Hibp.SetOnRequest(() => host.Clock.SetUtcNow(ticketExpiresAt));
            using var resTicket = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: completionToken, password: SafePassword);
            await ProblemAssert.IsAsync(resTicket, HttpStatusCode.Gone, "link_expired");
            Assert.Equal(hibpBeforeTicket + 1, host.Hibp.CallCount);
        }
        finally
        {
            host.Hibp.Reset();
        }

        await using var db = database.CreateContext();
        Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == linkEmail, Ct));
        Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == ticketEmail, Ct));
        Assert.Null((await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == linkEmail, Ct)).UsedAt);
        Assert.Null((await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == ticketEmail, Ct)).UsedAt);
    }

    [Fact]
    public async Task Complete_bang_ve_khi_link_da_het_han_van_201()
    {
        var email = NewEmail();
        var ct = $"ct_{Guid.NewGuid():N}";
        await SeedSignupRequestAsync(
            email: email,
            expiresAt: BaseTime,
            completionTokenHash: SignupCrypto.HashToken(ct),
            completionExpiresAt: BaseTime.AddMinutes(15));

        using var res = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ct, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
    }

    [Fact]
    public async Task Complete_bang_ve_khong_lam_hong_ve_cua_email_khac_va_khong_vo_hieu_ma_cua_email_khac()
    {
        var emailA = NewEmail();
        var credsA = await RequestAndDispatchAsync(emailA, TestIpGenerator.NextIpv4(), "vi");
        var ctA = await VerifyAndGetTokenAsync(emailA, credsA.Code);

        var emailB = NewEmail();
        var credsB = await RequestAndDispatchAsync(emailB, TestIpGenerator.NextIpv4(), "vi");
        var ctB = await VerifyAndGetTokenAsync(emailB, credsB.Code);

        var emailC = NewEmail();
        var credsC = await RequestAndDispatchAsync(emailC, TestIpGenerator.NextIpv4(), "vi");

        using (var completeA = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctA, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, completeA.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var rowB = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == emailB, Ct);
            Assert.Null(rowB.UsedAt);

            var rowC = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == emailC, Ct);
            Assert.True(rowC.CodeExpiresAt > BaseTime);
        }

        using (var completeB = await PostCompleteAsync(TestIpGenerator.NextIpv4(), completionToken: ctB, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, completeB.StatusCode);
        }

        using (var verifyC = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), emailC, credsC.Code))
        {
            Assert.Equal(HttpStatusCode.OK, verifyC.StatusCode);
        }
    }

    [Fact]
    public async Task Complete_mac_dinh_tai_khoan_moi_AiEnabled_Status_Theme_va_ngon_ngu_vi()
    {
        var email = NewEmail();
        var creds = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");

        using var res = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: creds.Token, password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var userObj = body.GetProperty("user");
        Assert.Equal("vi", userObj.GetProperty("uiLanguage").GetString());
        Assert.Equal("system", userObj.GetProperty("uiTheme").GetString());

        await using var db = database.CreateContext();
        var user = await db.Users.AsNoTracking().SingleAsync(u => u.Email == email, Ct);
        Assert.True(user.AiEnabled);
        Assert.Equal(AccountStatus.Active, user.Status);
        Assert.Equal(UiLanguage.Vi, user.UiLanguage);
        Assert.Equal(UiTheme.System, user.UiTheme);
        Assert.Equal(BaseTime, user.CreatedAt);
        Assert.Equal(BaseTime, user.UpdatedAt);
    }

    private async Task<SignupRequest> SeedSignupRequestAsync(
        string email,
        Guid? id = null,
        byte[]? tokenHash = null,
        string code = "123456",
        short codeAttempts = 0,
        DateTimeOffset? codeLockedUntil = null,
        DateTimeOffset? codeExpiresAt = null,
        DateTimeOffset? expiresAt = null,
        byte[]? completionTokenHash = null,
        DateTimeOffset? completionExpiresAt = null,
        DateTimeOffset? usedAt = null,
        UiLanguage language = UiLanguage.Vi,
        DateTimeOffset? createdAt = null)
    {
        var rowId = id ?? Guid.CreateVersion7();
        var created = createdAt ?? BaseTime;
        var row = new SignupRequest
        {
            Id = rowId,
            Email = email,
            TokenHash = tokenHash ?? SignupCrypto.HashToken($"sg_{Guid.NewGuid():N}"),
            CodeHash = SignupCrypto.HashCode(host.HmacKeyBytes, rowId, code),
            CodeAttempts = codeAttempts,
            CodeLockedUntil = codeLockedUntil,
            CodeExpiresAt = codeExpiresAt ?? created.AddMinutes(15),
            ExpiresAt = expiresAt ?? created.AddHours(24),
            CompletionTokenHash = completionTokenHash,
            CompletionExpiresAt = completionExpiresAt,
            UsedAt = usedAt,
            Language = language,
            CreatedAt = created,
        };

        await using var db = database.CreateContext();
        db.SignupRequests.Add(row);
        await db.SaveChangesAsync(Ct);
        return row;
    }

    private static Guid GuidWithLeadingHex(char hexDigit) =>
        Guid.Parse($"{hexDigit}{Guid.NewGuid().ToString("D")[1..]}");

    private async Task<TResult> RunWithDirectServiceAsync<TResult>(
        IInterceptor interceptor,
        Func<SignupCompleteService, Task<TResult>> action)
    {
        var dbOptions = new DbContextOptionsBuilder<LearnOpsDbContext>();
        dbOptions.UseLearnOpsPostgres(database.ApiConnectionString);
        dbOptions.AddInterceptors(interceptor);

        await using var db = new LearnOpsDbContext(dbOptions.Options);
        await using var scope = host.Api.Services.CreateAsyncScope();
        var sp = scope.ServiceProvider;
        var service = new SignupCompleteService(
            db,
            sp.GetRequiredService<IOptions<SignupOptions>>(),
            sp.GetRequiredService<IPwnedPasswordChecker>(),
            sp.GetRequiredService<IPasswordHasher<User>>(),
            sp.GetRequiredService<SessionService>(),
            host.Clock);

        return await action(service);
    }

    private sealed class SignupRequestUpdateCountingInterceptor : DbCommandInterceptor
    {
        public int SignupRequestUpdateCount { get; private set; }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (IsSignupRequestUpdate(command.CommandText))
            {
                SignupRequestUpdateCount++;
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class BeforeSignupRequestUpdateInterceptor(Func<CancellationToken, Task> onBeforeUpdate) : DbCommandInterceptor
    {
        public bool Triggered { get; private set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (!Triggered && IsSignupRequestUpdate(command.CommandText))
            {
                Triggered = true;
                await onBeforeUpdate(cancellationToken);
            }

            return result;
        }
    }

    private static bool IsSignupRequestUpdate(string sql) =>
        sql.Contains("UPDATE", StringComparison.OrdinalIgnoreCase)
        && sql.Contains("signup_requests", StringComparison.OrdinalIgnoreCase);

    /// <summary>Mọi cột của dòng thành chuỗi (byte[] base64, thời gian ISO) để so "DB không đổi".</summary>
    private static string RowSnapshot(object row) => string.Join("|", row.GetType().GetProperties()
        .Where(p => p.GetIndexParameters().Length == 0)
        .Select(p => p.GetValue(row) switch
        {
            null => $"{p.Name}=null",
            byte[] bytes => $"{p.Name}={Convert.ToBase64String(bytes)}",
            DateTimeOffset time => $"{p.Name}={time:O}",
            IFormattable f => $"{p.Name}={f.ToString(null, CultureInfo.InvariantCulture)}",
            var v => $"{p.Name}={v}",
        }));

    private async Task<IssuedCredentials> RequestAndDispatchAsync(string email, string ip, string language)
    {
        var before = host.Sender.Sent.Count(x => x.Message.To == email);
        await PostSignupAndDispatchAsync(email, ip, language);
        var sentAt = host.Clock.GetUtcNow();
        // Phải có email MỚI: BR-24 chặn lặng lẽ (vẫn 202), lấy email cũ sẽ làm test sai mà không biết.
        Assert.Equal(before + 1, host.Sender.Sent.Count(x => x.Message.To == email));
        var sent = host.Sender.Sent.Last(x => x.Message.To == email).Message;
        return new IssuedCredentials(ExtractToken(sent.Text), ExtractCode(sent.Text), sentAt);
    }

    private async Task PostSignupAndDispatchAsync(string email, string ip, string language = "vi")
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        using var res = await client.PostAsJsonAsync("/api/auth/signup", new { email, turnstileToken = "ok", language }, Ct);
        Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        await host.Api.Services.GetRequiredService<EmailDispatcher>().DispatchDueAsync(Ct);
    }

    private async Task<string> VerifyAndGetTokenAsync(string email, string code)
    {
        using var res = await PostVerifyCodeAsync(TestIpGenerator.NextIpv4(), email, code);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("completionToken").GetString()!;
    }

    private Task<HttpResponseMessage> GetLinkAsync(string ip, string token)
    {
        var client = host.Api.CreateBffClient(clientIp: ip);
        return client.GetAsync($"/api/auth/signup/links/{token}", Ct);
    }

    private Task<HttpResponseMessage> PostVerifyCodeAsync(string ip, string email, string code)
    {
        var client = host.Api.CreateBffClient(clientIp: ip);
        return client.PostAsJsonAsync("/api/auth/signup/verify-code", new { email, code }, Ct);
    }

    [Fact]
    public async Task TC204_Ten_hien_thi_thieu_trong_khoang_trang_chi_NUL_tra_400_chua_tao_user_link_con_dung_duoc()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var creds = await RequestAndDispatchAsync(email, ip, "vi");
        var hibpBefore = host.Hibp.CallCount;

        // Thiếu trường displayName hoàn toàn trong JSON, kiểm cả câu báo lỗi vi và en.
        var missingJson = JsonSerializer.Serialize(new { linkToken = creds.Token, password = SafePassword });
        using (var missingVi = await PostCompleteRawAsync(TestIpGenerator.NextIpv4(), missingJson, "vi"))
        {
            var err = await ProblemAssert.IsAsync(missingVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Dữ liệu không hợp lệ", err.GetProperty("title").GetString());
            Assert.Equal(
                "Tên hiển thị từ 1 đến 50 ký tự.",
                Assert.Single(err.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        using (var missingEn = await PostCompleteRawAsync(TestIpGenerator.NextIpv4(), missingJson, "en"))
        {
            var err = await ProblemAssert.IsAsync(missingEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Invalid data", err.GetProperty("title").GetString());
            Assert.Equal(
                "Display name must be between 1 and 50 characters.",
                Assert.Single(err.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        foreach (var badName in new string?[] { null, "", "   \t\r\n  ", "\0", "  \0  " })
        {
            using var res = await PostCompleteAsync(
                TestIpGenerator.NextIpv4(),
                linkToken: creds.Token,
                displayName: badName,
                password: SafePassword);
            var err = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("displayName", out var msgs));
            Assert.NotEmpty(msgs.EnumerateArray());
        }

        // Nửa cặp surrogate (JSON "\ud800") là lỗi của người gửi, không được thành 500.
        var brokenJson = $$"""{"linkToken":"{{creds.Token}}","displayName":"A\ud800","password":"{{SafePassword}}"}""";
        using (var broken = await PostCompleteRawAsync(TestIpGenerator.NextIpv4(), brokenJson, "vi"))
        {
            Assert.Equal(HttpStatusCode.BadRequest, broken.StatusCode);
        }

        // Kiểm cùng bước với mật khẩu: gửi cả hai sai phải báo lỗi cả hai trường.
        using (var bothBad = await PostCompleteAsync(
                   TestIpGenerator.NextIpv4(),
                   linkToken: creds.Token,
                   displayName: "   ",
                   password: "short"))
        {
            var err = await ProblemAssert.IsAsync(bothBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("displayName", out _));
            Assert.True(err.GetProperty("errors").TryGetProperty("password", out _));
        }

        // Chưa gọi HIBP, chưa tạo tài khoản và link chưa bị đánh dấu đã dùng.
        Assert.Equal(hibpBefore, host.Hibp.CallCount);
        await using (var db = database.CreateContext())
        {
            Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == email, Ct));
            var req = await db.SignupRequests.AsNoTracking().SingleAsync(r => r.Email == email, Ct);
            Assert.Null(req.UsedAt);
        }

        // Link vẫn dùng được với tên hợp lệ.
        using var okRes = await PostCompleteAsync(
            TestIpGenerator.NextIpv4(),
            linkToken: creds.Token,
            displayName: "Lộc",
            password: SafePassword);
        Assert.Equal(HttpStatusCode.Created, okRes.StatusCode);
        var body = await okRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("Lộc", body.GetProperty("user").GetProperty("displayName").GetString());

        await using (var db = database.CreateContext())
        {
            var saved = await db.Users.AsNoTracking().SingleAsync(u => u.Email == email, Ct);
            Assert.Equal("Lộc", saved.DisplayName);
        }
    }

    [Fact]
    public async Task TC204_Ten_hien_thi_cat_khoang_trang_hai_dau_bo_NUL_va_cho_phep_trung_giua_tai_khoan()
    {
        var email1 = NewEmail();
        var creds1 = await RequestAndDispatchAsync(email1, TestIpGenerator.NextIpv4(), "vi");

        using (var res1 = await PostCompleteAsync(
                   TestIpGenerator.NextIpv4(),
                   linkToken: creds1.Token,
                   displayName: "  Lộc\0  ",
                   password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, res1.StatusCode);
            var body1 = await res1.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Lộc", body1.GetProperty("user").GetProperty("displayName").GetString());
        }

        // Tài khoản thứ hai qua vé từ mã 6 số dùng cùng tên hiển thị với tài khoản thứ nhất.
        var email2 = NewEmail();
        var creds2 = await RequestAndDispatchAsync(email2, TestIpGenerator.NextIpv4(), "en");
        var completionToken = await VerifyAndGetTokenAsync(email2, creds2.Code);

        using (var res2 = await PostCompleteAsync(
                   TestIpGenerator.NextIpv4(),
                   completionToken: completionToken,
                   displayName: "  Lộc  ",
                   password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, res2.StatusCode);
            var body2 = await res2.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Lộc", body2.GetProperty("user").GetProperty("displayName").GetString());
        }

        await using var db = database.CreateContext();
        Assert.Equal("Lộc", (await db.Users.AsNoTracking().SingleAsync(u => u.Email == email1, Ct)).DisplayName);
        Assert.Equal("Lộc", (await db.Users.AsNoTracking().SingleAsync(u => u.Email == email2, Ct)).DisplayName);
    }

    [Fact]
    public async Task TC204_Log_luong_hoan_tat_dang_ky_khong_chua_ten_hien_thi()
    {
        const string secretName = "TenBiMatTC204-839201";
        var tooLongWithSecret = secretName + new string('x', 51 - secretName.Length);
        var email = NewEmail();
        var creds = await RequestAndDispatchAsync(email, TestIpGenerator.NextIpv4(), "vi");

        var logsBefore = host.Logs.Lines.Count;

        using (var badRes = await PostCompleteAsync(
                   TestIpGenerator.NextIpv4(),
                   linkToken: creds.Token,
                   displayName: tooLongWithSecret,
                   password: SafePassword))
        {
            await ProblemAssert.IsAsync(badRes, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var okRes = await PostCompleteAsync(
                   TestIpGenerator.NextIpv4(),
                   linkToken: creds.Token,
                   displayName: secretName,
                   password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, okRes.StatusCode);
        }

        var newLogs = host.Logs.Lines.Skip(logsBefore).ToArray();
        Assert.Contains(newLogs, line => line.Contains("POST /api/auth/signup/complete ", StringComparison.Ordinal));
        foreach (var line in newLogs)
        {
            Assert.DoesNotContain(secretName, line, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task TC204_Moc_bien_do_dai_ten_hien_thi_0_1_2_49_50_51_va_dau_to_hop_emoji()
    {
        var eLen0 = NewEmail();
        var cLen0 = await RequestAndDispatchAsync(eLen0, TestIpGenerator.NextIpv4(), "vi");
        using (var r0 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen0.Token, displayName: "", password: SafePassword))
        {
            var err = await ProblemAssert.IsAsync(r0, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("displayName", out _));
        }

        // Mốc 1 ký tự (dùng lại link của lần thử độ dài 0).
        using (var r1 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen0.Token, displayName: "A", password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, r1.StatusCode);
            Assert.Equal("A", (await r1.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        var eLen2 = NewEmail();
        var cLen2 = await RequestAndDispatchAsync(eLen2, TestIpGenerator.NextIpv4(), "vi");
        using (var r2 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen2.Token, displayName: "An", password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, r2.StatusCode);
            Assert.Equal("An", (await r2.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        var name49 = new string('a', 49);
        var eLen49 = NewEmail();
        var cLen49 = await RequestAndDispatchAsync(eLen49, TestIpGenerator.NextIpv4(), "vi");
        using (var r49 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen49.Token, displayName: name49, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, r49.StatusCode);
            Assert.Equal(name49, (await r49.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        var name50 = new string('ệ', 50);
        var eLen50 = NewEmail();
        var cLen50 = await RequestAndDispatchAsync(eLen50, TestIpGenerator.NextIpv4(), "vi");

        // Mốc 51 ký tự bị 400 và không tiêu thụ link.
        using (var r51 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen50.Token, displayName: new string('a', 51), password: SafePassword))
        {
            var err = await ProblemAssert.IsAsync(r51, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("displayName", out _));
        }

        // Mốc 50 ký tự có dấu kèm khoảng trắng hai đầu -> 201 và đã cắt còn đúng 50 ký tự.
        using (var r50 = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cLen50.Token, displayName: $"  {name50}  ", password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, r50.StatusCode);
            Assert.Equal(name50, (await r50.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        // Dấu dạng tổ hợp (NFD): 16 * 3 + 2 = 50 đơn vị UTF-16.
        var combining50 = string.Concat(Enumerable.Repeat("e\u0302\u0323", 16)) + "a\u0301";
        Assert.Equal(50, combining50.Length);
        var eCombining = NewEmail();
        var cCombining = await RequestAndDispatchAsync(eCombining, TestIpGenerator.NextIpv4(), "vi");
        using (var rCombining = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cCombining.Token, displayName: combining50, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, rCombining.StatusCode);
            Assert.Equal(combining50, (await rCombining.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        // Emoji: 25 emoji = 50 đơn vị UTF-16 (nhận); 26 emoji = 52 (400, không 500).
        var emoji50 = string.Concat(Enumerable.Repeat("😀", 25));
        var emoji52 = string.Concat(Enumerable.Repeat("😀", 26));
        Assert.Equal(50, emoji50.Length);
        Assert.Equal(52, emoji52.Length);
        var eEmoji = NewEmail();
        var cEmoji = await RequestAndDispatchAsync(eEmoji, TestIpGenerator.NextIpv4(), "vi");
        using (var rEmojiBad = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cEmoji.Token, displayName: emoji52, password: SafePassword))
        {
            var err = await ProblemAssert.IsAsync(rEmojiBad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(err.GetProperty("errors").TryGetProperty("displayName", out _));
        }

        using (var rEmojiOk = await PostCompleteAsync(TestIpGenerator.NextIpv4(), linkToken: cEmoji.Token, displayName: emoji50, password: SafePassword))
        {
            Assert.Equal(HttpStatusCode.Created, rEmojiOk.StatusCode);
            Assert.Equal(emoji50, (await rEmojiOk.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("user").GetProperty("displayName").GetString());
        }

        await using var db = database.CreateContext();
        Assert.Equal("A", (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eLen0, Ct)).DisplayName);
        Assert.Equal("An", (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eLen2, Ct)).DisplayName);
        Assert.Equal(name49, (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eLen49, Ct)).DisplayName);
        Assert.Equal(name50, (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eLen50, Ct)).DisplayName);
        Assert.Equal(combining50, (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eCombining, Ct)).DisplayName);
        Assert.Equal(emoji50, (await db.Users.AsNoTracking().SingleAsync(u => u.Email == eEmoji, Ct)).DisplayName);
    }

    private Task<HttpResponseMessage> PostCompleteAsync(
        string ip,
        string? linkToken = null,
        string? completionToken = null,
        string? displayName = DefaultDisplayName,
        string? password = null,
        string? userAgent = null,
        string? acceptLanguage = null)
    {
        var client = host.Api.CreateBffClient(clientIp: ip);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return client.PostAsJsonAsync(
            "/api/auth/signup/complete",
            new { linkToken, completionToken, displayName, password, userAgent },
            Ct);
    }

    private Task<HttpResponseMessage> PostCompleteRawAsync(string ip, string rawJson, string? acceptLanguage = null)
    {
        var client = host.Api.CreateBffClient(clientIp: ip);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return client.PostAsync(
            "/api/auth/signup/complete",
            new StringContent(rawJson, System.Text.Encoding.UTF8, "application/json"),
            Ct);
    }

    private WebApplicationFactory<Program> CreateCustomHost(IInterceptor? interceptor = null, int? maxAccounts = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
            builder.UseSetting("Auth:CodeHmacKey", host.HmacKey);
            builder.UseSetting("App:PublicUrl", PublicUrl);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", database.ApiConnectionString);
            builder.UseSetting(
                SignupOptions.MaxAccountsName,
                maxAccounts?.ToString(CultureInfo.InvariantCulture) ?? ApiFactory.SharedDbMaxAccounts);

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
                services.RemoveAll<ITurnstileVerifier>();
                services.AddSingleton<ITurnstileVerifier>(host.Turnstile);
                services.RemoveAll<IPwnedPasswordChecker>();
                services.AddSingleton<IPwnedPasswordChecker>(new SafeHibp());
                services.RemoveAll<IEmailSender>();
                services.AddSingleton<IEmailSender>(host.Sender);
                if (interceptor is not null)
                {
                    services.ConfigureDbContext<LearnOpsDbContext>(options => options.AddInterceptors(interceptor));
                }

                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
            });
        });

    [Fact]
    public void Kiem_log_ma_so_ngan_bo_qua_traceId_hex_nhung_bat_dung_khi_lo()
    {
        const string code = "189214";

        // Mã nằm giữa, đầu hoặc cuối chuỗi hex 32 ký tự (như traceId) không bị báo nhầm.
        Assert.False(LogCollector.ContainsSecret("""{"traceId":"4bf92f35189214a3ce929d0e0e4736ab","message":"ok"}""", code));
        Assert.False(LogCollector.ContainsSecret("""{"traceId":"1892143577b34da6a3ce929d0e0e4736","message":"ok"}""", code));
        Assert.False(LogCollector.ContainsSecret("""{"traceId":"4bf92f3577b34da6a3ce929d0e189214","message":"ok"}""", code));
        LogCollector.AssertDoesNotContain(
            ["""{"traceId":"4bf92f35189214a3ce929d0e0e4736ab","message":"ok"}"""],
            StringComparison.OrdinalIgnoreCase,
            code);

        // Mã đứng riêng, trong JSON hoặc sau dấu = vẫn bị bắt.
        var leakedLines = new[]
        {
            "Mã xác nhận 189214 đã gửi",
            """{"code":"189214"}""",
            """{"code":189214}""",
            "GET /verify?code=189214&x=1",
            "code=189214",
        };
        foreach (var line in leakedLines)
        {
            Assert.True(LogCollector.ContainsSecret(line, code), $"Phải bắt được mã bị lộ trong dòng: {line}");
            Assert.ThrowsAny<Exception>(() =>
                LogCollector.AssertDoesNotContain([line], StringComparison.OrdinalIgnoreCase, code));
        }
    }

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(host.Logs.Lines, StringComparison.OrdinalIgnoreCase, secrets);

    private static string ExtractToken(string text)
    {
        var match = SignupLinkRegex().Match(text);
        Assert.True(match.Success, $"Không tìm thấy link đăng ký: {text}");
        return match.Groups[1].Value;
    }

    private static string ExtractCode(string text)
    {
        var match = SixDigitCodeRegex().Match(text);
        Assert.True(match.Success, $"Không tìm thấy mã 6 số: {text}");
        return match.Groups[1].Value;
    }

    private static string DifferentCode(string code) =>
        code == "000000" ? "111111" : "000000";

    private static string StripTraceId(string json)
    {
        var node = System.Text.Json.Nodes.JsonNode.Parse(json)!.AsObject();
        node.Remove("traceId");
        return node.ToJsonString();
    }

    private static string NewEmail() => $"sc-{Guid.NewGuid():N}@learnops.test";

    private sealed record IssuedCredentials(string Token, string Code, DateTimeOffset SentAt);

    public sealed class SignupCompleteHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public PassAllTurnstile Turnstile { get; } = new();

        public FakeHibpHandler Hibp { get; } = new();

        public SignupTests.RecordingEmailSender Sender { get; } = new();

        public LogCollector Logs { get; } = new();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public byte[] HmacKeyBytes => Convert.FromBase64String(HmacKey);

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        /// <summary>
        /// DB riêng của class: worker gửi email của class khác không lấy mất email của class này,
        /// hạn mức email/ngày (BR-29) và trần tài khoản (BR-37) không cộng dồn với test khác.
        /// </summary>
        public SignupDatabase Db { get; private set; } = null!;

        public async ValueTask InitializeAsync()
        {
            Db = new SignupDatabase(database, await database.CreateSeparateDatabaseAsync());
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
                builder.UseSetting("Auth:CodeHmacKey", HmacKey);
                builder.UseSetting("App:PublicUrl", PublicUrl);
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
                    services.RemoveAll<ITurnstileVerifier>();
                    services.AddSingleton<ITurnstileVerifier>(Turnstile);
                    services.AddHttpClient<IPwnedPasswordChecker, LearnOps.Api.Modules.Platform.Passwords.HibpPasswordChecker>(
                            client => client.Timeout = LearnOps.Api.Modules.Platform.Passwords.HibpPasswordChecker.RequestTimeout)
                        .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(Hibp));
                    services.RemoveAll<IEmailSender>();
                    services.AddSingleton<IEmailSender>(Sender);
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                    services.AddSingleton<IStartupFilter, WhoAmIFilter>();
                });
            });

            Api.CreateClient().Dispose();
        }

        public async ValueTask DisposeAsync()
        {
            await Api.DisposeAsync();
            DatabaseFixture.ReleasePool(Db.ApiConnectionString);
        }
    }

    private sealed class WhoAmIFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            next(app);
            app.Map("/test/whoami", branch => branch.Run(async context =>
            {
                if (context.User.Identity?.IsAuthenticated != true)
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return;
                }

                await context.Response.WriteAsJsonAsync(new { userId = context.User.FindFirst("sub")?.Value });
            }));
        };
    }

    public sealed class PassAllTurnstile : ITurnstileVerifier
    {
        public void SetPassAll()
        {
        }

        public Task<TurnstileResult> VerifyAsync(string? token, IPAddress? remoteIp, CancellationToken cancellationToken = default) =>
            Task.FromResult(TurnstileResult.Passed);
    }

    public sealed class SafeHibp : IPwnedPasswordChecker
    {
        public Task<PwnedPasswordResult> CheckAsync(string password, CancellationToken cancellationToken = default) =>
            Task.FromResult(PwnedPasswordResult.NotPwned);
    }

    public sealed class FakeHibpHandler : HttpMessageHandler
    {
        private int _callCount;
        private Action? _onRequest;
        private Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _responder = EmptyOk;

        public int CallCount => Volatile.Read(ref _callCount);

        public void Reset()
        {
            _onRequest = null;
            _responder = EmptyOk;
        }

        public void SetOnRequest(Action onRequest) => _onRequest = onRequest;

        public void SetPwned(string password)
        {
#pragma warning disable CA5350
            var hex = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
            var suffix = hex[5..];
            _responder = (_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent($"{suffix}:123\r\n", System.Text.Encoding.UTF8, "text/plain"),
            });
        }

        public void SetStatusCode(HttpStatusCode status) =>
            _responder = (_, _) => Task.FromResult(new HttpResponseMessage(status));

        public void SetHangForever() =>
            _responder = async (_, ct) =>
            {
                await Task.Delay(Timeout.InfiniteTimeSpan, ct);
                return new HttpResponseMessage(HttpStatusCode.OK);
            };

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref _callCount);
            _onRequest?.Invoke();
            return _responder(request, cancellationToken);
        }

        private static Task<HttpResponseMessage> EmptyOk(HttpRequestMessage _, CancellationToken __) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("", System.Text.Encoding.UTF8, "text/plain"),
            });
    }

    private sealed class NonDisposingHandler(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        protected override void Dispose(bool disposing)
        {
        }
    }

    private sealed class LockWaitInterceptor(string connectionString, long lockKey, string sqlMarker) : DbCommandInterceptor
    {
        private int _entered;
        private readonly TaskCompletionSource _secondEntered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly int _classId = unchecked((int)(lockKey >> 32));
        private readonly int _objId = unchecked((int)(lockKey & 0xFFFF_FFFF));

        public bool ObservedLockWait { get; private set; }

        /// <summary>Chỉ bật ở pha hoàn tất song song; bước đăng ký cũng đếm users (BR-37) và không được chặn.</summary>
        public bool Armed { get; set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (Armed
                && command.CommandText.Contains("users", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains(sqlMarker, StringComparison.OrdinalIgnoreCase))
            {
                var order = Interlocked.Increment(ref _entered);
                if (order == 1)
                {
                    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                    await using var conn = new NpgsqlConnection(connectionString);
                    await conn.OpenAsync(deadline.Token);
                    while (!_secondEntered.Task.IsCompleted && !deadline.IsCancellationRequested)
                    {
                        await using var cmd = new NpgsqlCommand(
                            "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND classid::int = @c AND objid::int = @o AND NOT granted)",
                            conn);
                        cmd.Parameters.AddWithValue("c", _classId);
                        cmd.Parameters.AddWithValue("o", _objId);
                        if ((bool)(await cmd.ExecuteScalarAsync(deadline.Token))!)
                        {
                            ObservedLockWait = true;
                            break;
                        }

                        await Task.Delay(10, deadline.Token);
                    }
                }
                else if (order == 2)
                {
                    _secondEntered.TrySetResult();
                }
            }

            return result;
        }
    }

    private sealed class InsertDuplicateUserBeforeSaveInterceptor(string connectionString, string email) : SaveChangesInterceptor
    {
        public bool Inserted { get; private set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (!Inserted
                && eventData.Context is not null
                && eventData.Context.ChangeTracker.Entries<User>()
                    .Any(e => e.State == EntityState.Added && e.Entity.Email == email))
            {
                Inserted = true;
                await using var db = DatabaseFixture.CreateContext(connectionString);
                var now = DateTimeOffset.UtcNow;
                db.Users.Add(new User
                {
                    Email = email,
                    EmailVerifiedAt = now,
                    DisplayName = DefaultDisplayName,
                    SecurityStamp = "dup",
                    CreatedAt = now,
                    UpdatedAt = now,
                });
                await db.SaveChangesAsync(cancellationToken);
            }

            return result;
        }
    }

    [GeneratedRegex(@"https://learnops\.test/signup/set-password\?token=(sg_[A-Za-z0-9_-]+)")]
    private static partial Regex SignupLinkRegex();

    [GeneratedRegex(@"\b(\d{6})\b")]
    private static partial Regex SixDigitCodeRegex();
}

internal static class BffClientExtensions
{
    /// <summary>Client như BFF gọi vào: kèm khóa nội bộ và IP thật của trình duyệt.</summary>
    public static HttpClient CreateBffClient(this WebApplicationFactory<Program> api, string? clientIp = null)
    {
        var client = api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        if (clientIp is not null)
        {
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, clientIp);
        }

        return client;
    }
}

/// <summary>DB riêng cho một class test, cùng các hàm tiện như <see cref="DatabaseFixture"/>.</summary>
public sealed class SignupDatabase(DatabaseFixture fixture, string apiConnectionString)
{
    public string ApiConnectionString { get; } = apiConnectionString;

    public LearnOpsDbContext CreateContext() => DatabaseFixture.CreateContext(ApiConnectionString);

    public Task<string> CreateSeparateDatabaseAsync() => fixture.CreateSeparateDatabaseAsync();

    public async Task<User> AddUserAsync(CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var user = new User
        {
            Email = $"{Guid.NewGuid():N}@learnops.test",
            EmailVerifiedAt = now,
            DisplayName = "Người dùng",
            SecurityStamp = "stamp",
            CreatedAt = now,
            UpdatedAt = now,
        };
        await using var db = CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(cancellationToken);
        return user;
    }
}
