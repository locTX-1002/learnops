using System.Data.Common;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.PasswordReset;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Passwords;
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
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-10, UC-03, BR-01, BR-03, BR-24, BR-29, BR-40, BR-46, NFR-07.
// TC-03d, TC-47, TC-48, TC-49, TC-134, TC-151, TC-152, TC-161, TC-242.
public sealed partial class PasswordResetTests : IClassFixture<PasswordResetTests.PasswordResetHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 22, 10, 0, 0, TimeSpan.Zero);
    private const string PublicUrl = "https://learnops.test";
    private const string ValidTurnstileToken = "turnstile-ok";
    private const string OldPassword = "Old@2026-Strong-Password";
    private const string NewPassword = "New@2026-Strong-Password";

    private readonly SignupDatabase database;
    private readonly PasswordResetHost host;

    public PasswordResetTests(PasswordResetHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
        host.Turnstile.Reset();
        host.Hibp.Reset();
        host.Sender.Sent.Clear();
        host.Sender.OnSend = null;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC47_Email_co_va_khong_co_tai_khoan_phan_hoi_giong_het_chi_email_co_nhan_link()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var missingEmail = NewEmail();
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();

        using var existingRes = await PostResetRequestAsync(ip1, user.Email, ValidTurnstileToken);
        using var missingRes = await PostResetRequestAsync(ip2, missingEmail, ValidTurnstileToken);

        Assert.Equal(HttpStatusCode.Accepted, existingRes.StatusCode);
        Assert.Equal(missingRes.StatusCode, existingRes.StatusCode);

        var existingBody = await existingRes.Content.ReadAsByteArrayAsync(Ct);
        var missingBody = await missingRes.Content.ReadAsByteArrayAsync(Ct);
        Assert.Empty(existingBody);
        Assert.Equal(existingBody, missingBody);

        var existingHeaders = StableHeaders(existingRes);
        var missingHeaders = StableHeaders(missingRes);
        Assert.Equal(existingHeaders, missingHeaders);

        await using (var db = database.CreateContext())
        {
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == missingEmail, Ct));

            var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == user.Email, Ct);
            Assert.Equal(EmailKind.ResetPassword, outbox.Kind);
            Assert.Equal((short)1, outbox.Priority);
            Assert.Equal(BaseTime.AddMinutes(30), outbox.ExpiresAt);
            Assert.Null(outbox.Payload);
            Assert.Equal(user.UiLanguage, outbox.Language);
            Assert.Equal(user.Id, outbox.UserId);
            Assert.Equal(IPAddress.Parse(ip1), outbox.RequestIp);
        }

        var countBefore = host.Sender.Sent.Count;
        await DispatchAsync();
        Assert.Equal(countBefore + 1, host.Sender.Sent.Count);

        var sent = host.Sender.Sent[^1].Message;
        Assert.Equal(user.Email, sent.To);
        var token = ExtractResetTokenFromBoth(sent);

        await using (var db = database.CreateContext())
        {
            var tokenRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.UserId == user.Id, Ct);
            Assert.Equal(OneTimeTokenPurpose.ResetPassword, tokenRow.Purpose);
            Assert.Equal(SignupCrypto.HashToken(token), tokenRow.TokenHash);
            Assert.Contains(tokenRow.TokenHash, b => b != 0);
            Assert.Equal(BaseTime.AddMinutes(30), tokenRow.ExpiresAt);
            Assert.Null(tokenRow.UsedAt);
        }

        AssertLogsDoNotContain(user.Email, missingEmail, token, ip1, ip2);
    }

    [Fact]
    public async Task TC134_70_email_dang_ky_da_gui_thi_dang_ky_bi_chan_dat_lai_van_gui_binh_thuong()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var clock = new FakeTimeProvider(BaseTime);
            var sender = new SignupTests.RecordingEmailSender();
            await using var sepHost = CreateCustomHost(sepConn, clock: clock, sender: sender);
            await SeedSentEmailsAsync(sepConn, EmailKind.SignupLink, EmailPolicy.DailySignupLimit, BaseTime);

            var signupEmail = NewEmail();
            var user = await SeedUserInAsync(sepConn, NewEmail(), OldPassword, UiLanguage.Vi);

            using var signupClient = sepHost.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            using var signupRes = await signupClient.PostAsJsonAsync(
                "/api/auth/signup",
                new { email = signupEmail, turnstileToken = ValidTurnstileToken, language = "vi" },
                Ct);
            await ProblemAssert.IsAsync(signupRes, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
            Assert.True(signupRes.Headers.Contains("Retry-After"));

            var resetIp = TestIpGenerator.NextIpv4();
            var issued = await RequestAndDispatchResetAsync(sepHost, clock, sender, user.Email, resetIp);
            Assert.StartsWith("pr_", issued.Token, StringComparison.Ordinal);

            await using var db = DatabaseFixture.CreateContext(sepConn);
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == signupEmail, Ct));
            var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == user.Email, Ct);
            Assert.Equal(EmailStatus.Sent, outbox.Status);
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task TC80a_BR29_Bien_99_email_gui_duoc_100_tra_429_qua_00_00_UTC_mo_lai()
    {
        // Đổi kiểm tra hạn mức ngày 100 email hoặc log cảnh báo trong PasswordResetService.RequestResetAsync thì đỏ.
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var clock = new FakeTimeProvider(BaseTime);
            var sender = new SignupTests.RecordingEmailSender();
            var logs = new LogCollector();
            await using var sepHost = CreateCustomHost(sepConn, clock: clock, sender: sender, logs: logs);
            await SeedSentEmailsAsync(sepConn, EmailKind.SignupLink, EmailPolicy.DailySignupLimit, BaseTime);
            await SeedSentEmailsAsync(sepConn, EmailKind.ResetPassword, EmailPolicy.DailyLimit - EmailPolicy.DailySignupLimit - 1, BaseTime);

            var user = await SeedUserInAsync(sepConn, NewEmail(), OldPassword, UiLanguage.Vi);

            // Email thứ 100 (99 đã gửi hôm nay): vẫn gửi được.
            var first = await RequestAndDispatchResetAsync(sepHost, clock, sender, user.Email, TestIpGenerator.NextIpv4());
            Assert.StartsWith("pr_", first.Token, StringComparison.Ordinal);

            // Đủ 100/100: trả 429 email_quota_exhausted kèm retryAfterSeconds chính xác đến 00:00 UTC hôm sau và ghi log cảnh báo.
            var expectedRetry = (int)Math.Ceiling((new DateTimeOffset(BaseTime.UtcDateTime.Date.AddDays(1), TimeSpan.Zero) - BaseTime).TotalSeconds);
            using (var client = sepHost.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
            {
                using var blocked = await client.PostAsJsonAsync(
                    "/api/auth/password-reset",
                    new { email = user.Email, turnstileToken = ValidTurnstileToken },
                    Ct);
                await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
                var body = await blocked.Content.ReadFromJsonAsync<JsonElement>(Ct);
                Assert.Equal(expectedRetry, body.GetProperty("retryAfterSeconds").GetInt32());
                Assert.Equal(expectedRetry.ToString(CultureInfo.InvariantCulture), blocked.Headers.GetValues("Retry-After").Single());
            }

            Assert.Contains(logs.Lines, line => line.Contains("Hết hạn mức email đặt lại mật khẩu", StringComparison.Ordinal)
                && line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal));

            // Lần bị chặn không được xếp thêm email: chỉ có email của lần đầu.
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.Equal(1, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
            }

            // Qua 00:00 UTC: mở lại hạn mức.
            var nextDay = new DateTimeOffset(BaseTime.UtcDateTime.Date.AddDays(1), TimeSpan.Zero);
            clock.SetUtcNow(nextDay);
            var afterMidnight = await RequestAndDispatchResetAsync(sepHost, clock, sender, user.Email, TestIpGenerator.NextIpv4());
            Assert.StartsWith("pr_", afterMidnight.Token, StringComparison.Ordinal);
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task BR24_Tron_dang_ky_va_dat_lai_3_lan_moi_email_lan_4_khong_gui_va_bien_59_61_phut()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);

        // 1 đăng ký + 1 đặt lại = 2 (dưới ngưỡng), thêm 1 đặt lại = 3 (đúng ngưỡng).
        await SeedBr24OutboxAsync(user.Email, EmailKind.AlreadyRegistered, IPAddress.Parse(TestIpGenerator.NextIpv4()), BaseTime.AddMinutes(-59));
        await SeedBr24OutboxAsync(user.Email, EmailKind.ResetPassword, IPAddress.Parse(TestIpGenerator.NextIpv4()), BaseTime.AddMinutes(-30));

        using (var third = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, third.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(3, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
        }

        // Lần thứ 4 trong cửa sổ 1 giờ (lần đầu mới cách 59 phút): vẫn 202 nhưng không xếp outbox.
        using (var fourth = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, fourth.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(3, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
        }

        // Trôi thêm 2 phút: lần đầu lúc BaseTime - 59m nay cách now đúng 61 phút -> ra khỏi cửa sổ, gửi được.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var fifth = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, fifth.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(4, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
            // Chuyển các dòng chỉ dùng để đếm BR-24 sang Expired để worker của test sau không gửi nhầm.
            await db.EmailOutbox
                .Where(x => x.ToEmail == user.Email && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    [Fact]
    public async Task Nhieu_yeu_cau_dat_lai_mat_khau_cung_luc_cung_email_chi_tao_dung_3_dong_outbox()
    {
        // Bỏ pg_advisory_xact_lock trong PasswordResetService.RequestResetAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        const int concurrentRequests = 4;
        var lockKey = SignupCrypto.AdvisoryLockKey(SignupService.OutboxLockScope, user.Email);
        var interceptor = new Br24ResetRaceInterceptor(database.ApiConnectionString, lockKey, concurrentRequests);
        await using var raceApi = CreateCustomHost(database.ApiConnectionString, interceptor: interceptor);

        var clients = Enumerable.Range(0, concurrentRequests)
            .Select(_ => raceApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4()))
            .ToArray();
        HttpResponseMessage[] responses = [];
        try
        {
            responses = await Task.WhenAll(clients.Select(client =>
                client.PostAsJsonAsync(
                    "/api/auth/password-reset",
                    new { email = user.Email, turnstileToken = ValidTurnstileToken },
                    Ct)));

            foreach (var response in responses)
            {
                Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
                Assert.Empty(await response.Content.ReadAsByteArrayAsync(Ct));
            }

            await using var db = database.CreateContext();
            var rows = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.ToEmail == user.Email)
                .ToListAsync(Ct);
            Assert.Equal(3, rows.Count);
            Assert.All(rows, r => Assert.Equal(EmailKind.ResetPassword, r.Kind));
            Assert.True(interceptor.ObservedLockWait, "Kỳ vọng request đồng thời phải chờ pg_advisory_xact_lock.");
        }
        finally
        {
            foreach (var response in responses)
            {
                response.Dispose();
            }

            foreach (var client in clients)
            {
                client.Dispose();
            }

            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => x.ToEmail == user.Email && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    [Fact]
    public async Task BR24_IP_v6_64_9_va_10_lan_gui_duoc_lan_11_tra_202_khong_xep_outbox()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);

        // Seed 9 dòng trong cùng dải /64 nhưng khác email để chỉ chạm ngưỡng IP.
        for (var i = 1; i <= 9; i++)
        {
            var kind = i % 2 == 0 ? EmailKind.SignupLink : EmailKind.ResetPassword;
            await SeedBr24OutboxAsync(NewEmail(), kind, IPAddress.Parse($"2001:db8:4d01:aa::{i}"), BaseTime.AddMinutes(-10));
        }

        // Lần thứ 10 từ IP khác cùng /64: vẫn xếp outbox.
        using (var tenth = await PostResetRequestAsync("2001:db8:4d01:aa::10", user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, tenth.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
            // Tránh để sót dòng Queued sang test sau chạy trên cùng DB của class.
            await db.EmailOutbox
                .Where(x => x.ToEmail == user.Email && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }

        // Lần thứ 11 từ IP khác cùng /64: vẫn 202 nhưng không thêm outbox.
        using (var eleventh = await PostResetRequestAsync("2001:db8:4d01:aa::11", user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, eleventh.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
        }

        // IPv4-mapped IPv6 phải chuẩn hóa về IPv4 và tính chung với IPv4 trong BR-24.
        var ipv4 = TestIpGenerator.NextIpv4();
        for (var i = 1; i <= 10; i++)
        {
            await SeedBr24OutboxAsync(NewEmail(), EmailKind.ResetPassword, IPAddress.Parse(ipv4), BaseTime.AddMinutes(-5));
        }

        var mappedEmail = NewEmail();
        var mappedUser = await SeedUserAsync(mappedEmail, OldPassword, UiLanguage.Vi);
        using (var mappedBlocked = await PostResetRequestAsync($"::ffff:{ipv4}", mappedUser.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, mappedBlocked.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == mappedUser.Email, Ct));
        }
    }

    [Fact]
    public async Task Turnstile_thieu_hoac_sai_tra_403_Turnstile_loi_cho_qua_202_va_ghi_log()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);

        host.Turnstile.SetFail();
        using (var missing = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, null))
        {
            await ProblemAssert.IsAsync(missing, HttpStatusCode.Forbidden, "turnstile_required");
        }

        using (var invalid = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, "bad-token"))
        {
            await ProblemAssert.IsAsync(invalid, HttpStatusCode.Forbidden, "turnstile_required");
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
        }

        // Turnstile lỗi: cho qua 202, xếp outbox và ghi log cảnh báo.
        host.Turnstile.SetServiceError();
        using (var bypassed = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), user.Email, "any-token"))
        {
            Assert.Equal(HttpStatusCode.Accepted, bypassed.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == user.Email, Ct));
            await db.EmailOutbox
                .Where(x => x.ToEmail == user.Email && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }

        Assert.Contains(host.Logs.Lines, line => line.Contains("Turnstile", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Validate_email_thieu_sai_dinh_dang_hoac_qua_dai_tra_400()
    {
        var tooLong = new string('a', 250) + "@a.co";
        foreach (var badEmail in new string?[] { null, "", "   ", "khong-phai-email", tooLong })
        {
            using var res = await PostResetRequestAsync(TestIpGenerator.NextIpv4(), badEmail, ValidTurnstileToken);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("email", out _));
        }
    }

    [Fact]
    public async Task TC49_Link_dat_lai_bien_thoi_gian_29_59_200_30_00_410_30_01_410()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(29).AddSeconds(59));
        using (var before = await GetResetLinkAsync(ip, issued.Token))
        {
            Assert.Equal(HttpStatusCode.OK, before.StatusCode);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(30));
        using (var exact = await GetResetLinkAsync(ip, issued.Token))
        {
            await ProblemAssert.IsAsync(exact, HttpStatusCode.Gone, "link_expired");
        }

        using (var completeExact = await PostResetCompleteAsync(ip, issued.Token, NewPassword))
        {
            await ProblemAssert.IsAsync(completeExact, HttpStatusCode.Gone, "link_expired");
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(30).AddSeconds(1));
        using (var after = await GetResetLinkAsync(ip, issued.Token))
        {
            await ProblemAssert.IsAsync(after, HttpStatusCode.Gone, "link_expired");
        }
    }

    [Fact]
    public async Task Kiem_link_va_dat_lai_dung_thoi_diem_expires_at_tra_410_khong_goi_hibp_va_chan_trong_transaction()
    {
        // Đổi <= thành < hoặc > thành >= ở mốc expires_at trong PasswordResetService thì đỏ.
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);
        var expiresAt = BaseTime.AddMinutes(30);

        host.Clock.SetUtcNow(expiresAt);
        using (var checkExact = await GetResetLinkAsync(ip, issued.Token))
        {
            await ProblemAssert.IsAsync(checkExact, HttpStatusCode.Gone, "link_expired");
        }

        var hibpBefore = host.Hibp.CallCount;
        using (var completeExact = await PostResetCompleteAsync(ip, issued.Token, NewPassword))
        {
            await ProblemAssert.IsAsync(completeExact, HttpStatusCode.Gone, "link_expired");
        }

        Assert.Equal(hibpBefore, host.Hibp.CallCount);

        // Chạm đúng mốc expires_at ngay trước transaction (sau bước kiểm trước HIBP).
        host.Clock.SetUtcNow(expiresAt.AddSeconds(-1));
        var hibpBeforeTx = host.Hibp.CallCount;
        try
        {
            host.Hibp.SetOnRequest(() => host.Clock.SetUtcNow(expiresAt));
            using var completeAtTxBoundary = await PostResetCompleteAsync(ip, issued.Token, NewPassword);
            await ProblemAssert.IsAsync(completeAtTxBoundary, HttpStatusCode.Gone, "link_expired");
            Assert.Equal(hibpBeforeTx + 1, host.Hibp.CallCount);
        }
        finally
        {
            host.Hibp.Reset();
        }

        await using var db = database.CreateContext();
        var tokenRow = await db.OneTimeTokens.AsNoTracking()
            .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issued.Token), Ct);
        Assert.Null(tokenRow.UsedAt);

        var updatedUser = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(user.PasswordHash, updatedUser.PasswordHash);
        Assert.Equal(user.SecurityStamp, updatedUser.SecurityStamp);
        Assert.Equal(0, await db.Sessions.AsNoTracking().CountAsync(s => s.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task GET_link_2_lan_khong_doi_DB_co_ReferrerPolicy_va_dat_duoc_mat_khau()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        string snapshotBefore;
        await using (var db = database.CreateContext())
        {
            var row = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.UserId == user.Id, Ct);
            snapshotBefore = TokenSnapshot(row);
        }

        for (var i = 0; i < 2; i++)
        {
            using var res = await GetResetLinkAsync(ip, issued.Token);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.True(res.Headers.TryGetValues("Referrer-Policy", out var refValues));
            Assert.Equal(["no-referrer"], refValues);

            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(SignupCrypto.MaskEmail(user.Email), body.GetProperty("email").GetString());
            Assert.Equal(BaseTime.AddMinutes(30), body.GetProperty("expiresAt").GetDateTimeOffset());
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.UserId == user.Id, Ct);
            Assert.Equal(snapshotBefore, TokenSnapshot(row));
            Assert.Null(row.UsedAt);
        }

        using (var unknown = await GetResetLinkAsync(ip, "pr_khong_ton_tai"))
        {
            await ProblemAssert.IsAsync(unknown, HttpStatusCode.Gone, "link_expired");
        }

        using var complete = await PostResetCompleteAsync(ip, issued.Token, NewPassword);
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
    }

    [Fact]
    public async Task Yeu_cau_2_link_lien_tiep_L1_bi_vo_hieu_410_L2_con_han_200_va_email_vi_en()
    {
        var viUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();

        var l1 = await RequestAndDispatchResetAsync(viUser.Email, ip);
        Assert.Contains("Đặt lại mật khẩu", l1.Message.Subject, StringComparison.Ordinal);

        host.Clock.Advance(TimeSpan.FromMinutes(1));
        var l2 = await RequestAndDispatchResetAsync(viUser.Email, ip);

        using (var checkL1 = await GetResetLinkAsync(ip, l1.Token))
        {
            await ProblemAssert.IsAsync(checkL1, HttpStatusCode.Gone, "link_expired");
        }

        using (var completeL1 = await PostResetCompleteAsync(ip, l1.Token, NewPassword))
        {
            await ProblemAssert.IsAsync(completeL1, HttpStatusCode.Gone, "link_expired");
        }

        using (var checkL2 = await GetResetLinkAsync(ip, l2.Token))
        {
            Assert.Equal(HttpStatusCode.OK, checkL2.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var l1Row = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(l1.Token), Ct);
            Assert.Equal(BaseTime.AddMinutes(1), l1Row.ExpiresAt);
            Assert.Null(l1Row.UsedAt);
        }

        var enUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.En);
        var enIssued = await RequestAndDispatchResetAsync(enUser.Email, TestIpGenerator.NextIpv4());
        Assert.Contains("Reset", enIssued.Message.Subject, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("30 minutes", enIssued.Message.Text, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("30 minutes", enIssued.Message.Html, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Tai_khoan_PendingDeletion_van_gui_link_va_dat_lai_mat_khau_duoc()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi, AccountStatus.PendingDeletion);
        var ip = TestIpGenerator.NextIpv4();

        var issued = await RequestAndDispatchResetAsync(user.Email, ip);
        using (var check = await GetResetLinkAsync(ip, issued.Token))
        {
            Assert.Equal(HttpStatusCode.OK, check.StatusCode);
        }

        using (var complete = await PostResetCompleteAsync(ip, issued.Token, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        }

        using var login = await PostLoginAsync(ip, user.Email, NewPassword);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task TC48_Dat_mat_khau_moi_thu_hoi_moi_phien_cu_mo_khoa_tu_dang_nhap_va_link_dung_lai_410()
    {
        // Bỏ lọc theo user, theo phiên còn sống, theo loại hoặc hạn của link khi thu hồi trong
        // PasswordResetService.CompleteAsync thì đỏ. Tranh chấp giữa hai request do test khác kiểm.
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.En);
        var userB = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var oldStamp = user.SecurityStamp;
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var ip3 = TestIpGenerator.NextIpv4();
        var ipB = TestIpGenerator.NextIpv4();

        var session1 = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var session2 = await LoginAndGetTokensAsync(ip2, user.Email, OldPassword);
        var sessionB = await LoginAndGetTokensAsync(ipB, userB.Email, OldPassword);

        // Phiên A đã đăng xuất từ trước: đặt lại mật khẩu không được ghi đè lúc và lý do thu hồi.
        var loggedOutAt = BaseTime.AddSeconds(30);
        var loggedOutA = await LoginAndGetTokensAsync(ip2, user.Email, OldPassword);
        await using (var db = database.CreateContext())
        {
            Assert.Equal(1, await db.Sessions.Where(s => s.Id == loggedOutA.SessionId).ExecuteUpdateAsync(
                s => s.SetProperty(x => x.RevokedAt, loggedOutAt).SetProperty(x => x.RevokeReason, SessionRevokeReason.Logout), Ct));
        }

        // Khóa đăng nhập ở IP 1 sau 5 lần sai.
        await TriggerLockoutAsync(ip1, user.Email);

        var issued = await RequestAndDispatchResetAsync(user.Email, ip3);
        var issuedB = await RequestAndDispatchResetAsync(userB.Email, ipB);

        // Làm mới session1 ở +1 phút để session1 có 1 token cũ đã dùng (used_at = +1m) và 1 token hiện tại chưa dùng.
        var rotatedAt = BaseTime.AddMinutes(1);
        host.Clock.SetUtcNow(rotatedAt);
        (Guid SessionId, string AccessToken, string RefreshToken) session1Refreshed;
        using (var refreshRes = await PostRefreshAsync(ip1, session1.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, refreshRes.StatusCode);
            var refreshBody = await refreshRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            session1Refreshed = (
                refreshBody.GetProperty("sessionId").GetGuid(),
                refreshBody.GetProperty("accessToken").GetString()!,
                refreshBody.GetProperty("refreshToken").GetString()!);
        }

        var session1OldRefreshHash = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(session1.RefreshToken));
        var session1CurrentRefreshHash = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(session1Refreshed.RefreshToken));

        var otherLiveResetAId = Guid.CreateVersion7();
        var usedResetAId = Guid.CreateVersion7();
        var otherPurposeAId = Guid.CreateVersion7();
        var expiredResetAId = Guid.CreateVersion7();
        await using (var db = database.CreateContext())
        {
            db.OneTimeTokens.AddRange(
                new OneTimeToken
                {
                    Id = otherLiveResetAId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    ExpiresAt = BaseTime.AddMinutes(25),
                    CreatedAt = BaseTime,
                },
                new OneTimeToken
                {
                    Id = usedResetAId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    ExpiresAt = BaseTime.AddMinutes(25),
                    UsedAt = BaseTime.AddMinutes(-5),
                    CreatedAt = BaseTime.AddMinutes(-10),
                },
                new OneTimeToken
                {
                    Id = otherPurposeAId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.SetPassword,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    ExpiresAt = BaseTime.AddMinutes(25),
                    CreatedAt = BaseTime,
                },
                new OneTimeToken
                {
                    Id = expiredResetAId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    ExpiresAt = BaseTime.AddMinutes(-1),
                    CreatedAt = BaseTime.AddMinutes(-31),
                });
            await db.SaveChangesAsync(Ct);
        }

        var resetAt = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(resetAt);
        using var complete = await PostResetCompleteAsync(ip3, issued.Token, NewPassword, userAgent: "ResetBrowser/2.0");
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);

        var body = await complete.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var properties = body.EnumerateObject().Select(p => p.Name).Order().ToArray();
        Assert.Equal(
            ["accessToken", "accessTokenExpiresAt", "refreshToken", "refreshTokenExpiresAt", "sessionId", "user"],
            properties);
        Assert.StartsWith("rt_", body.GetProperty("refreshToken").GetString(), StringComparison.Ordinal);

        var newAccessToken = body.GetProperty("accessToken").GetString()!;
        var newRefreshToken = body.GetProperty("refreshToken").GetString()!;
        var newSessionId = body.GetProperty("sessionId").GetGuid();
        Assert.Equal(user.Id, body.GetProperty("user").GetProperty("id").GetGuid());
        Assert.Equal(user.Email, body.GetProperty("user").GetProperty("email").GetString());
        Assert.Equal("en", body.GetProperty("user").GetProperty("uiLanguage").GetString());
        Assert.Equal("system", body.GetProperty("user").GetProperty("uiTheme").GetString());

        await using (var db = database.CreateContext())
        {
            var updatedUser = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.NotEqual(oldStamp, updatedUser.SecurityStamp);
            Assert.NotEqual(user.PasswordHash, updatedUser.PasswordHash);

            var old1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session1.SessionId, Ct);
            var old2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session2.SessionId, Ct);
            var intactB = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionB.SessionId, Ct);
            Assert.Equal((resetAt, SessionRevokeReason.PasswordChanged), (old1.RevokedAt, old1.RevokeReason));
            Assert.Equal((resetAt, SessionRevokeReason.PasswordChanged), (old2.RevokedAt, old2.RevokeReason));
            Assert.Null(intactB.RevokedAt);
            Assert.Null(intactB.RevokeReason);
            var oldLoggedOut = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == loggedOutA.SessionId, Ct);
            Assert.Equal((loggedOutAt, SessionRevokeReason.Logout), (oldLoggedOut.RevokedAt, oldLoggedOut.RevokeReason));

            var newSession = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == newSessionId, Ct);
            Assert.Null(newSession.RevokedAt);
            Assert.Equal(IPAddress.Parse(ip3), newSession.Ip);
            Assert.Equal("ResetBrowser/2.0", newSession.UserAgent);

            var old1UsedBefore = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == session1OldRefreshHash, Ct);
            var old1Current = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == session1CurrentRefreshHash, Ct);
            var old2Current = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == session2.SessionId, Ct);
            var refreshB = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == sessionB.SessionId, Ct);
            Assert.Equal(rotatedAt, old1UsedBefore.UsedAt);
            Assert.Equal(resetAt, old1Current.UsedAt);
            Assert.Equal(resetAt, old2Current.UsedAt);
            Assert.Null(refreshB.UsedAt);

            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));

            var tokenRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issued.Token), Ct);
            Assert.Equal(resetAt, tokenRow.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(30), tokenRow.ExpiresAt);

            var tokenBRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issuedB.Token), Ct);
            Assert.Null(tokenBRow.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(30), tokenBRow.ExpiresAt);

            var otherLiveResetA = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.Id == otherLiveResetAId, Ct);
            var usedResetA = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.Id == usedResetAId, Ct);
            var otherPurposeA = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.Id == otherPurposeAId, Ct);
            var expiredResetA = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.Id == expiredResetAId, Ct);
            Assert.Equal(resetAt, otherLiveResetA.ExpiresAt);
            Assert.Null(otherLiveResetA.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(25), usedResetA.ExpiresAt);
            Assert.Equal(BaseTime.AddMinutes(-5), usedResetA.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(25), otherPurposeA.ExpiresAt);
            Assert.Null(otherPurposeA.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(-1), expiredResetA.ExpiresAt);
            Assert.Null(expiredResetA.UsedAt);
        }

        // Hai phiên cũ của A bị từ chối cả refresh lẫn access token.
        using (var r1 = await PostRefreshAsync(ip1, session1Refreshed.RefreshToken))
        {
            await ProblemAssert.IsAsync(r1, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var r2 = await PostRefreshAsync(ip2, session2.RefreshToken))
        {
            await ProblemAssert.IsAsync(r2, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var w1 = await GetWhoAmIAsync(ip1, session1Refreshed.AccessToken))
        {
            Assert.Equal(HttpStatusCode.Unauthorized, w1.StatusCode);
        }

        using (var w2 = await GetWhoAmIAsync(ip2, session2.AccessToken))
        {
            Assert.Equal(HttpStatusCode.Unauthorized, w2.StatusCode);
        }

        // Phiên mới của A dùng được bình thường.
        using (var w3 = await GetWhoAmIAsync(ip3, newAccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, w3.StatusCode);
        }

        // Phiên, link đặt lại và refresh token của B giữ nguyên.
        using (var wB = await GetWhoAmIAsync(ipB, sessionB.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, wB.StatusCode);
        }

        using (var linkB = await GetResetLinkAsync(ipB, issuedB.Token))
        {
            Assert.Equal(HttpStatusCode.OK, linkB.StatusCode);
        }

        using (var refreshBRes = await PostRefreshAsync(ipB, sessionB.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, refreshBRes.StatusCode);
        }

        // Dùng lại link trả 410.
        using (var reuseGet = await GetResetLinkAsync(ip3, issued.Token))
        {
            await ProblemAssert.IsAsync(reuseGet, HttpStatusCode.Gone, "link_expired");
        }

        using (var reusePost = await PostResetCompleteAsync(ip3, issued.Token, NewPassword))
        {
            await ProblemAssert.IsAsync(reusePost, HttpStatusCode.Gone, "link_expired");
        }

        AssertLogsDoNotContain(
            user.Email,
            userB.Email,
            OldPassword,
            NewPassword,
            issued.Token,
            issuedB.Token,
            session1.AccessToken,
            session1.RefreshToken,
            session1Refreshed.AccessToken,
            session1Refreshed.RefreshToken,
            session2.AccessToken,
            session2.RefreshToken,
            sessionB.AccessToken,
            sessionB.RefreshToken,
            newAccessToken,
            newRefreshToken,
            ip1,
            ip2,
            ip3,
            ipB);
    }

    [Fact]
    public async Task TC03d_Sau_khi_dat_lai_dang_nhap_tu_IP_bi_khoa_bang_mat_khau_moi_200_mat_khau_cu_401()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var ip3 = TestIpGenerator.NextIpv4();

        await TriggerLockoutAsync(ip1, user.Email);
        await TriggerLockoutAsync(ip2, user.Email);

        var issued = await RequestAndDispatchResetAsync(user.Email, ip3);
        using (var complete = await PostResetCompleteAsync(ip3, issued.Token, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        }

        using (var wrongPassword = await PostLoginAsync(ip1, user.Email, OldPassword))
        {
            await ProblemAssert.IsAsync(wrongPassword, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        using (var okLogin = await PostLoginAsync(ip1, user.Email, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, okLogin.StatusCode);
        }

        // Khóa ở IP 2 cũng đã được mở.
        using (var okLoginIp2 = await PostLoginAsync(ip2, user.Email, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, okLoginIp2.StatusCode);
        }
    }

    [Fact]
    public async Task TC152_Mat_khau_7_129_tra_400_khong_dung_link_8_128_tra_200()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        using (var emptyToken = await PostResetCompleteAsync(ip, "", "Valid123!"))
        {
            var body = await ProblemAssert.IsAsync(emptyToken, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("token", out _));
        }

        using (var tooShort = await PostResetCompleteAsync(ip, issued.Token, new string('a', 7)))
        {
            var body = await ProblemAssert.IsAsync(tooShort, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("password", out _));
        }

        using (var tooLong = await PostResetCompleteAsync(ip, issued.Token, new string('a', 129)))
        {
            var body = await ProblemAssert.IsAsync(tooLong, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("password", out _));
        }

        // Link vẫn chưa bị tiêu thụ.
        using (var stillValid = await GetResetLinkAsync(ip, issued.Token))
        {
            Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);
        }

        // Mật khẩu đúng 8 ký tự: 200.
        using (var len8 = await PostResetCompleteAsync(ip, issued.Token, new string('A', 8)))
        {
            Assert.Equal(HttpStatusCode.OK, len8.StatusCode);
        }

        // Mật khẩu đúng 128 ký tự: 200.
        host.Clock.Advance(TimeSpan.FromMinutes(1));
        var issued2 = await RequestAndDispatchResetAsync(user.Email, ip);
        using (var len128 = await PostResetCompleteAsync(ip, issued2.Token, new string('B', 128)))
        {
            Assert.Equal(HttpStatusCode.OK, len128.StatusCode);
        }
    }

    [Fact]
    public async Task HIBP_lo_tra_400_khong_dung_link_HIBP_loi_cho_qua_va_token_sai_410_truoc_HIBP()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        // Token sai trả 410 trước khi gọi HIBP.
        var hibpCallsBefore = host.Hibp.CallCount;
        using (var badToken = await PostResetCompleteAsync(ip, "pr_khong_ton_tai", NewPassword))
        {
            await ProblemAssert.IsAsync(badToken, HttpStatusCode.Gone, "link_expired");
        }

        Assert.Equal(hibpCallsBefore, host.Hibp.CallCount);

        // HIBP báo lộ -> 400 password_pwned, link chưa bị dùng.
        host.Hibp.SetPwned("Leaked@12345");
        using (var pwned = await PostResetCompleteAsync(ip, issued.Token, "Leaked@12345"))
        {
            await ProblemAssert.IsAsync(pwned, HttpStatusCode.BadRequest, "password_pwned");
        }

        using (var stillValid = await GetResetLinkAsync(ip, issued.Token))
        {
            Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);
        }

        // HIBP lỗi 500 -> fail open, trả 200 và ghi log cảnh báo.
        host.Hibp.SetStatusCode(HttpStatusCode.InternalServerError);
        using (var bypassed = await PostResetCompleteAsync(ip, issued.Token, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, bypassed.StatusCode);
        }

        Assert.Contains(host.Logs.Lines, line => line.Contains("HIBP", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Hai_request_dat_mat_khau_cung_link_cung_luc_dung_1_lan_200_1_lan_410()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        var interceptor = new ResetLockWaitInterceptor(database.ApiConnectionString);
        await using var raceApi = CreateCustomHost(database.ApiConnectionString, interceptor: interceptor);

        using var c1 = raceApi.CreateBffClient(clientIp: ip);
        using var c2 = raceApi.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());

        var pwd1 = "RaceOne@2026-Strong";
        var pwd2 = "RaceTwo@2026-Strong";

        interceptor.Armed = true;
        var t1 = c1.PostAsJsonAsync("/api/auth/password-reset/complete", new { token = issued.Token, password = pwd1 }, Ct);
        var t2 = c2.PostAsJsonAsync("/api/auth/password-reset/complete", new { token = issued.Token, password = pwd2 }, Ct);
        var responses = await Task.WhenAll(t1, t2);

        try
        {
            Assert.True(interceptor.ObservedLockWait, "Interceptor phải quan sát được request thứ hai chờ khóa trên one_time_tokens.");
            var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
            Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Gone], statuses);

            var gone = responses.Single(r => r.StatusCode == HttpStatusCode.Gone);
            await ProblemAssert.IsAsync(gone, HttpStatusCode.Gone, "link_expired");

            var winnerIndex = responses[0].StatusCode == HttpStatusCode.OK ? 0 : 1;
            var winnerPassword = winnerIndex == 0 ? pwd1 : pwd2;
            var loserPassword = winnerIndex == 0 ? pwd2 : pwd1;

            await using var db = database.CreateContext();
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            var hasher = new PasswordHasher<User>();
            Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, winnerPassword));
            Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, loserPassword));
            Assert.Equal(1, await db.Sessions.AsNoTracking().CountAsync(s => s.UserId == user.Id && s.RevokedAt == null, Ct));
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
    public async Task Loi_khi_tao_phien_moi_thi_khong_doi_mat_khau_giu_phien_cu_va_link_dung_lai_duoc()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var oldSession = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        await TriggerLockoutAsync(ip1, user.Email);
        var issued = await RequestAndDispatchResetAsync(user.Email, ip2);

        // Xin thêm yêu cầu thứ hai để dòng ResetPassword ở trạng thái Queued (không chạy worker).
        using (var secondReq = await PostResetRequestAsync(ip2, user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, secondReq.StatusCode);
        }

        Guid queuedOutboxId;
        await using (var db = database.CreateContext())
        {
            queuedOutboxId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);
        }

        await using (var failingApi = CreateCustomHost(database.ApiConnectionString, interceptor: new FailSessionInsertInterceptor()))
        {
            using var client = failingApi.CreateBffClient(clientIp: ip2);
            using var failed = await client.PostAsJsonAsync(
                "/api/auth/password-reset/complete",
                new { token = issued.Token, password = NewPassword },
                Ct);
            await ProblemAssert.IsAsync(failed, HttpStatusCode.InternalServerError, "internal_error");
        }

        await using (var db = database.CreateContext())
        {
            var unchangedUser = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(user.PasswordHash, unchangedUser.PasswordHash);
            Assert.Equal(user.SecurityStamp, unchangedUser.SecurityStamp);

            var stillActive = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == oldSession.SessionId, Ct);
            Assert.Null(stillActive.RevokedAt);

            Assert.Equal(1, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));

            var tokenRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issued.Token), Ct);
            Assert.Null(tokenRow.UsedAt);

            var stillQueued = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedOutboxId, Ct);
            Assert.Equal(EmailStatus.Queued, stillQueued.Status);
        }

        // Thử lại trên host bình thường thành công.
        using var retry = await PostResetCompleteAsync(ip2, issued.Token, NewPassword);
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);

        await using (var db = database.CreateContext())
        {
            var cancelled = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedOutboxId, Ct);
            Assert.Equal(EmailStatus.Expired, cancelled.Status);
            Assert.Null(cancelled.ContentSealed);
        }
    }

    [Fact]
    public async Task Hoan_tat_dat_lai_huy_email_dat_lai_cho_gui_Queued_va_Deferred_worker_khong_gui_them()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        using (var secondReq = await PostResetRequestAsync(ip, user.Email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, secondReq.StatusCode);
        }

        Guid queuedId;
        var deferredId = Guid.CreateVersion7();
        await using (var db = database.CreateContext())
        {
            queuedId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);

            db.EmailOutbox.Add(new OutboxEmail
            {
                Id = deferredId,
                UserId = user.Id,
                ToEmail = user.Email,
                Kind = EmailKind.ResetPassword,
                Language = user.UiLanguage,
                Priority = EmailPolicy.Priority(EmailKind.ResetPassword),
                Status = EmailStatus.Deferred,
                ContentSealed = [1, 2, 3],
                ScheduledFor = BaseTime.AddHours(1),
                ExpiresAt = BaseTime.AddHours(2),
                CreatedAt = BaseTime,
            });
            await db.SaveChangesAsync(Ct);
        }

        using (var complete = await PostResetCompleteAsync(ip, issued.Token, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var queued = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedId, Ct);
            Assert.Equal(EmailStatus.Expired, queued.Status);
            Assert.Null(queued.ContentSealed);

            var deferred = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == deferredId, Ct);
            Assert.Equal(EmailStatus.Expired, deferred.Status);
            Assert.Null(deferred.ContentSealed);
        }

        var sentBefore = host.Sender.Sent.Count;
        await DispatchAsync();
        Assert.Equal(sentBefore, host.Sender.Sent.Count);

        await using (var db = database.CreateContext())
        {
            var tokens = await db.OneTimeTokens.AsNoTracking().Where(t => t.UserId == user.Id).ToListAsync(Ct);
            var onlyToken = Assert.Single(tokens);
            Assert.Equal(SignupCrypto.HashToken(issued.Token), onlyToken.TokenHash);
            Assert.Equal(BaseTime, onlyToken.UsedAt);
        }
    }

    [Fact]
    public async Task Hoan_tat_dat_lai_khong_huy_email_cua_user_khac_loai_khac_hoac_dang_gui()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var otherUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        var otherUserResetQueuedId = Guid.CreateVersion7();
        var sameUserAlertQueuedId = Guid.CreateVersion7();
        var sameUserNoticeDeferredId = Guid.CreateVersion7();
        var sameUserResetSendingId = Guid.CreateVersion7();
        var claimedUntil = BaseTime.AddMinutes(2);

        await using (var db = database.CreateContext())
        {
            db.EmailOutbox.AddRange(
                new OutboxEmail
                {
                    Id = otherUserResetQueuedId,
                    UserId = otherUser.Id,
                    ToEmail = otherUser.Email,
                    Kind = EmailKind.ResetPassword,
                    Language = otherUser.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.ResetPassword),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = sameUserAlertQueuedId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.TokenReuseAlert,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.TokenReuseAlert),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = sameUserNoticeDeferredId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.NewDevice,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.NewDevice),
                    Status = EmailStatus.Deferred,
                    ScheduledFor = BaseTime.AddHours(1),
                    ExpiresAt = BaseTime.AddHours(2),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = sameUserResetSendingId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.ResetPassword,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.ResetPassword),
                    Status = EmailStatus.Sending,
                    ClaimedUntil = claimedUntil,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                });
            await db.SaveChangesAsync(Ct);
        }

        Guid[] seededIds = [otherUserResetQueuedId, sameUserAlertQueuedId, sameUserNoticeDeferredId, sameUserResetSendingId];
        try
        {
            using var complete = await PostResetCompleteAsync(ip, issued.Token, NewPassword);
            Assert.Equal(HttpStatusCode.OK, complete.StatusCode);

            await using var db = database.CreateContext();
            var otherReset = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == otherUserResetQueuedId, Ct);
            Assert.Equal(EmailStatus.Queued, otherReset.Status);

            var sameAlert = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == sameUserAlertQueuedId, Ct);
            Assert.Equal(EmailStatus.Queued, sameAlert.Status);

            var sameNotice = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == sameUserNoticeDeferredId, Ct);
            Assert.Equal(EmailStatus.Deferred, sameNotice.Status);

            var sameSending = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == sameUserResetSendingId, Ct);
            Assert.Equal(EmailStatus.Sending, sameSending.Status);
            Assert.Equal(claimedUntil, sameSending.ClaimedUntil);
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => seededIds.Contains(x.Id))
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.Status, EmailStatus.Expired)
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null), Ct);
        }
    }

    [Fact]
    public async Task Gui_lai_email_dat_lai_sau_loi_mo_ho_dung_cung_link_va_chi_1_dong_one_time_tokens()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var clock = new FakeTimeProvider(BaseTime);
            var sender = new SignupTests.RecordingEmailSender();
            await using var sepHost = CreateCustomHost(sepConn, clock: clock, sender: sender);
            var user = await SeedUserInAsync(sepConn, NewEmail(), OldPassword, UiLanguage.Vi);

            using var client = sepHost.CreateBffClient(clientIp: TestIpGenerator.NextIpv4());
            using var reqRes = await client.PostAsJsonAsync(
                "/api/auth/password-reset",
                new { email = user.Email, turnstileToken = ValidTurnstileToken },
                Ct);
            Assert.Equal(HttpStatusCode.Accepted, reqRes.StatusCode);

            using var stopping = new CancellationTokenSource();
            var attempts = new List<(EmailMessage Message, string Key)>();
            sender.OnSend = (message, key) =>
            {
                attempts.Add((message, key));
                if (attempts.Count == 1)
                {
                    stopping.Cancel();
                    // Giả lập kết nối đứt sau khi nhà cung cấp đã nhận email (kết quả mơ hồ).
                    throw new IOException("connection reset after provider accepted");
                }
            };

            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await Assert.ThrowsAsync<IOException>(() => dispatcher.DispatchDueAsync(stopping.Token));

            Guid outboxId;
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var pending = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == user.Email, Ct);
                outboxId = pending.Id;
                Assert.Equal((EmailStatus.Sending, 1), (pending.Status, pending.Attempts));
                Assert.NotNull(pending.ContentSealed);
                Assert.Equal(1, await db.OneTimeTokens.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct));
            }

            clock.SetUtcNow(BaseTime.AddMinutes(2).AddSeconds(1));
            await dispatcher.DispatchDueAsync(Ct);

            Assert.Equal(2, attempts.Count);
            Assert.Equal($"outbox/{outboxId}", attempts[0].Key);
            Assert.Equal(attempts[0].Key, attempts[1].Key);
            Assert.Equal(attempts[0].Message.Subject, attempts[1].Message.Subject);
            Assert.Equal(attempts[0].Message.Text, attempts[1].Message.Text);
            Assert.Equal(attempts[0].Message.Html, attempts[1].Message.Html);

            var token1 = ExtractResetTokenFromBoth(attempts[0].Message);
            var token2 = ExtractResetTokenFromBoth(attempts[1].Message);
            Assert.Equal(token1, token2);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var sent = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == outboxId, Ct);
                Assert.Equal(EmailStatus.Sent, sent.Status);
                Assert.Null(sent.ContentSealed);
                Assert.Equal(1, await db.OneTimeTokens.AsNoTracking().CountAsync(t => t.UserId == user.Id, Ct));
            }

            using var complete = await client.PostAsJsonAsync(
                "/api/auth/password-reset/complete",
                new { token = token1, password = NewPassword },
                Ct);
            Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task Mat_quyen_giu_viec_truoc_khi_composer_vao_transaction_khong_tao_token_khong_vo_hieu_token_cu_va_khong_gui()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var clock = new FakeTimeProvider(BaseTime);
            var sender = new SignupTests.RecordingEmailSender();
            var logs = new LogCollector();
            var user = await SeedUserInAsync(sepConn, NewEmail(), OldPassword, UiLanguage.Vi);
            var oldTokenId = Guid.CreateVersion7();
            var oldTokenExpiresAt = BaseTime.AddMinutes(20);
            var outboxId = Guid.CreateVersion7();
            var newClaim = BaseTime.AddMinutes(10);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                db.OneTimeTokens.Add(new OneTimeToken
                {
                    Id = oldTokenId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    ExpiresAt = oldTokenExpiresAt,
                    CreatedAt = BaseTime.AddMinutes(-10),
                });
                db.EmailOutbox.Add(new OutboxEmail
                {
                    Id = outboxId,
                    Kind = EmailKind.ResetPassword,
                    ToEmail = user.Email,
                    Language = UiLanguage.Vi,
                    UserId = user.Id,
                    Priority = EmailPolicy.Priority(EmailKind.ResetPassword),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                });
                await db.SaveChangesAsync(Ct);
            }

            var stealer = new StealClaimOnComposerTransactionInterceptor(sepConn, outboxId, newClaim);
            await using var sepHost = CreateCustomHost(sepConn, clock: clock, sender: sender, logs: logs, interceptor: stealer);

            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            Assert.True(stealer.StoleClaim, "Interceptor phải đổi claimed_until trước khi composer kiểm giữ việc.");
            Assert.Empty(sender.Sent);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var rows = await db.OneTimeTokens.AsNoTracking().Where(t => t.UserId == user.Id).ToListAsync(Ct);
                var onlyRow = Assert.Single(rows);
                Assert.Equal(oldTokenId, onlyRow.Id);
                Assert.Equal(oldTokenExpiresAt, onlyRow.ExpiresAt);

                var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == outboxId, Ct);
                Assert.Equal((EmailStatus.Sending, 2, newClaim), (outbox.Status, outbox.Attempts, outbox.ClaimedUntil));
                Assert.Null(outbox.ContentSealed);
                Assert.Null(outbox.LastError);
            }

            Assert.Contains(
                logs.Lines,
                line => line.Contains("Mất quyền giữ email", StringComparison.Ordinal) && line.Contains(outboxId.ToString(), StringComparison.Ordinal));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task TC151_Tron_5_API_link_30_lan_phut_lan_31_tra_429_IP_khac_binh_thuong()
    {
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        using var client1 = host.Api.CreateBffClient(clientIp: ip1);
        using var client2 = host.Api.CreateBffClient(clientIp: ip2);

        for (var i = 1; i <= 30; i++)
        {
            using var res = (i % 5) switch
            {
                1 => await client1.GetAsync("/api/auth/signup/links/sg_bad", Ct),
                2 => await client1.GetAsync("/api/auth/password-reset/links/pr_bad", Ct),
                3 => await client1.PostAsJsonAsync("/api/auth/signup/verify-code", new { email = "a@example.com", code = "123456" }, Ct),
                4 => await client1.PostAsJsonAsync("/api/auth/signup/complete", new { linkToken = "sg_bad", displayName = "Lộc", password = NewPassword }, Ct),
                _ => await client1.PostAsJsonAsync("/api/auth/password-reset/complete", new { token = "pr_bad", password = NewPassword }, Ct),
            };
            Assert.NotEqual(HttpStatusCode.TooManyRequests, res.StatusCode);
        }

        using var limited = await client1.GetAsync("/api/auth/password-reset/links/pr_bad", Ct);
        var body = await ProblemAssert.IsAsync(limited, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(limited.Headers.Contains("Retry-After"));
        Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() >= 1);

        using var otherIp = await client2.GetAsync("/api/auth/password-reset/links/pr_bad", Ct);
        await ProblemAssert.IsAsync(otherIp, HttpStatusCode.Gone, "link_expired");
    }

    [Fact]
    public async Task TC242_Quen_mat_khau_10_lan_phut_moi_IP_lan_11_tra_429_IP_khac_binh_thuong()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        using var client1 = host.Api.CreateBffClient(clientIp: ip1);
        using var client2 = host.Api.CreateBffClient(clientIp: ip2);

        try
        {
            // Dùng email chưa có tài khoản để không xếp dòng email_outbox (tránh chạm BR-24 10 email/giờ/IP và BR-29).
            for (var i = 1; i <= 10; i++)
            {
                using var res = await client1.PostAsJsonAsync(
                    "/api/auth/password-reset",
                    new { email = NewEmail(), turnstileToken = ValidTurnstileToken },
                    Ct);
                Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
            }

            // Phân biệt 429 rate_limited của giới hạn IP (BR-40) với BR-24 (202 trung tính) và BR-29 (429 email_quota_exhausted).
            using var limited = await client1.PostAsJsonAsync(
                "/api/auth/password-reset",
                new { email = user.Email, turnstileToken = ValidTurnstileToken },
                Ct);
            var body = await ProblemAssert.IsAsync(limited, HttpStatusCode.TooManyRequests, "rate_limited");
            Assert.True(limited.Headers.Contains("Retry-After"));
            Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() >= 1);

            await using (var db = database.CreateContext())
            {
                Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == user.Email, Ct));
            }

            using var otherIp = await client2.PostAsJsonAsync(
                "/api/auth/password-reset",
                new { email = user.Email, turnstileToken = ValidTurnstileToken },
                Ct);
            Assert.Equal(HttpStatusCode.Accepted, otherIp.StatusCode);

            await using (var db = database.CreateContext())
            {
                var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == user.Email, Ct);
                Assert.Equal(EmailKind.ResetPassword, outbox.Kind);
            }
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => x.ToEmail == user.Email && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    [Fact]
    public async Task TC161_GET_link_dat_lai_che_token_trong_log_hien_ba_dau_sao()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        using var res = await GetResetLinkAsync(ip, issued.Token);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        Assert.Contains(host.Logs.Lines, line => line.Contains("/api/auth/password-reset/links/***", StringComparison.Ordinal));
        AssertLogsDoNotContain(issued.Token);
    }

    [Fact]
    public async Task Token_kem_khoang_trang_dau_cuoi_van_dat_lai_mat_khau_duoc_200()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        using (var blankToken = await PostResetCompleteAsync(ip, "   ", NewPassword))
        {
            var body = await ProblemAssert.IsAsync(blankToken, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("token", out _));
        }

        using (var checkPadded = await GetResetLinkAsync(ip, Uri.EscapeDataString($" {issued.Token} ")))
        {
            Assert.Equal(HttpStatusCode.OK, checkPadded.StatusCode);
        }

        using (var completePadded = await PostResetCompleteAsync(ip, $"  {issued.Token}  ", NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, completePadded.StatusCode);
        }

        using var login = await PostLoginAsync(ip, user.Email, NewPassword);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task Token_rong_va_dai_hon_200_ky_tu_tra_410_dung_200_ky_tu_duoc_xu_ly()
    {
        // Đổi kiểm tra token rỗng hoặc MaxTokenInputLength trong PasswordResetService.CheckLinkAsync/CompleteAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var token200 = $"pr_{Guid.NewGuid():N}".PadRight(PasswordResetPolicy.MaxTokenInputLength, 'x');
        var token201 = $"pr_{Guid.NewGuid():N}".PadRight(PasswordResetPolicy.MaxTokenInputLength + 1, 'y');
        Assert.Equal(PasswordResetPolicy.MaxTokenInputLength, token200.Length);
        Assert.Equal(PasswordResetPolicy.MaxTokenInputLength + 1, token201.Length);

        var emptyHash = SignupCrypto.HashToken("");
        var emptyId = Guid.CreateVersion7();
        await using (var db = database.CreateContext())
        {
            db.OneTimeTokens.AddRange(
                new OneTimeToken
                {
                    Id = emptyId,
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = emptyHash,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OneTimeToken
                {
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashToken(token200),
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OneTimeToken
                {
                    UserId = user.Id,
                    Purpose = OneTimeTokenPurpose.ResetPassword,
                    TokenHash = SignupCrypto.HashToken(token201),
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                });
            await db.SaveChangesAsync(Ct);
        }

        try
        {
            // CheckLinkAsync qua HTTP (Trim -> "") và gọi service trực tiếp với "" -> 410 / LinkExpired.
            using (var blankGet = await GetResetLinkAsync(ip, "%20%20"))
            {
                await ProblemAssert.IsAsync(blankGet, HttpStatusCode.Gone, "link_expired");
            }

            await using (var scope = host.Api.Services.CreateAsyncScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<PasswordResetService>();
                var emptyCheck = await service.CheckLinkAsync("", Ct);
                Assert.Equal(PasswordResetLinkCheckFailureKind.LinkExpired, emptyCheck.Failure);

                var emptyComplete = await service.CompleteAsync("", NewPassword, null, IPAddress.Parse(ip), Ct);
                Assert.Equal(CompletePasswordResetFailureKind.LinkExpired, emptyComplete.Failure);
            }

            // Vượt biên 201 ký tự -> 410, không gọi HIBP, không đánh dấu dùng.
            using (var overGet = await GetResetLinkAsync(ip, token201))
            {
                await ProblemAssert.IsAsync(overGet, HttpStatusCode.Gone, "link_expired");
            }

            var hibpBefore = host.Hibp.CallCount;
            using (var overComplete = await PostResetCompleteAsync(ip, token201, NewPassword))
            {
                await ProblemAssert.IsAsync(overComplete, HttpStatusCode.Gone, "link_expired");
            }

            Assert.Equal(hibpBefore, host.Hibp.CallCount);

            // Đúng biên 200 ký tự -> vẫn xử lý được ở cả kiểm link lẫn hoàn tất.
            using (var exactGet = await GetResetLinkAsync(ip, token200))
            {
                Assert.Equal(HttpStatusCode.OK, exactGet.StatusCode);
            }

            using (var exactComplete = await PostResetCompleteAsync(ip, token200, NewPassword))
            {
                Assert.Equal(HttpStatusCode.OK, exactComplete.StatusCode);
            }

            await using var db = database.CreateContext();
            var row200 = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(token200), Ct);
            var row201 = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(token201), Ct);
            var updatedUser = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(BaseTime, row200.UsedAt);
            Assert.Null(row201.UsedAt);
            Assert.NotEqual(user.PasswordHash, updatedUser.PasswordHash);
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.OneTimeTokens.Where(t => t.Id == emptyId).ExecuteDeleteAsync(Ct);
        }
    }

    [Fact]
    public async Task Cap_nhat_user_tra_0_dong_thi_rollback_tra_410_va_link_chua_bi_danh_dau_dung()
    {
        // Đổi nhánh updatedUser == 0 trong PasswordResetService.CompleteAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var oldSession = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var issued = await RequestAndDispatchResetAsync(user.Email, ip2);

        var interceptor = new SuppressUserUpdateInterceptor();
        await using (var customApi = CreateCustomHost(database.ApiConnectionString, interceptor: interceptor))
        {
            using var client = customApi.CreateBffClient(clientIp: ip2);
            using var res = await client.PostAsJsonAsync(
                "/api/auth/password-reset/complete",
                new { token = issued.Token, password = NewPassword },
                Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Gone, "link_expired");
        }

        Assert.True(interceptor.WasTriggered, "Interceptor phải chặn UPDATE users và trả 0 dòng.");

        await using (var db = database.CreateContext())
        {
            var tokenRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issued.Token), Ct);
            Assert.Null(tokenRow.UsedAt);

            var unchangedUser = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(user.PasswordHash, unchangedUser.PasswordHash);
            Assert.Equal(user.SecurityStamp, unchangedUser.SecurityStamp);

            var sessions = await db.Sessions.AsNoTracking().Where(s => s.UserId == user.Id).ToListAsync(Ct);
            var onlySession = Assert.Single(sessions);
            Assert.Equal(oldSession.SessionId, onlySession.Id);
            Assert.Null(onlySession.RevokedAt);
        }

        using var stillValid = await GetResetLinkAsync(ip2, issued.Token);
        Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);
    }

    [Theory]
    [InlineData(UiLanguage.En, UiTheme.Light, "en", "light")]
    [InlineData(UiLanguage.En, UiTheme.Dark, "en", "dark")]
    [InlineData(UiLanguage.Vi, UiTheme.Light, "vi", "light")]
    public async Task Hoan_tat_dat_lai_tra_dung_uiLanguage_va_uiTheme(
        UiLanguage language, UiTheme theme, string expectedLanguage, string expectedTheme)
    {
        // Đổi ánh xạ UiLanguage hoặc UiTheme trong PasswordResetService.CompleteAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), OldPassword, language, theme: theme);
        var ip = TestIpGenerator.NextIpv4();
        var issued = await RequestAndDispatchResetAsync(user.Email, ip);

        using var complete = await PostResetCompleteAsync(ip, issued.Token, NewPassword);
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);

        var body = await complete.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var userJson = body.GetProperty("user");
        Assert.Equal(expectedLanguage, userJson.GetProperty("uiLanguage").GetString());
        Assert.Equal(expectedTheme, userJson.GetProperty("uiTheme").GetString());

        await using var db = database.CreateContext();
        var tokenRow = await db.OneTimeTokens.AsNoTracking().SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(issued.Token), Ct);
        Assert.Equal(BaseTime, tokenRow.UsedAt);
    }

    [Fact]
    public async Task Thieu_IP_tra_500_internal_error_tren_ca_3_API_dat_lai_mat_khau()
    {
        using var client = host.Api.CreateBffClient(clientIp: null);

        using (var request = await client.PostAsJsonAsync(
                   "/api/auth/password-reset",
                   new { email = "a@example.com", turnstileToken = ValidTurnstileToken },
                   Ct))
        {
            await ProblemAssert.IsAsync(request, HttpStatusCode.InternalServerError, "internal_error");
        }

        using (var check = await client.GetAsync("/api/auth/password-reset/links/pr_bad", Ct))
        {
            await ProblemAssert.IsAsync(check, HttpStatusCode.InternalServerError, "internal_error");
        }

        using (var complete = await client.PostAsJsonAsync(
                   "/api/auth/password-reset/complete",
                   new { token = "pr_bad", password = NewPassword },
                   Ct))
        {
            await ProblemAssert.IsAsync(complete, HttpStatusCode.InternalServerError, "internal_error");
        }
    }

    private async Task<HttpResponseMessage> PostResetRequestAsync(string ip, string? email, string? turnstileToken)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/password-reset", new { email, turnstileToken }, Ct);
    }

    private async Task<HttpResponseMessage> GetResetLinkAsync(string ip, string token)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.GetAsync($"/api/auth/password-reset/links/{token}", Ct);
    }

    private async Task<HttpResponseMessage> PostResetCompleteAsync(string ip, string token, string password, string? userAgent = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/password-reset/complete", new { token, password, userAgent }, Ct);
    }

    private async Task<HttpResponseMessage> PostLoginAsync(string ip, string email, string password)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/login", new { email, password, turnstileToken = ValidTurnstileToken }, Ct);
    }

    private async Task<HttpResponseMessage> PostRefreshAsync(string ip, string refreshToken)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken }, Ct);
    }

    private async Task<HttpResponseMessage> GetWhoAmIAsync(string ip, string accessToken)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return await client.GetAsync("/test/whoami", Ct);
    }

    private async Task<(Guid SessionId, string AccessToken, string RefreshToken)> LoginAndGetTokensAsync(
        string ip, string email, string password)
    {
        using var res = await PostLoginAsync(ip, email, password);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        return (
            body.GetProperty("sessionId").GetGuid(),
            body.GetProperty("accessToken").GetString()!,
            body.GetProperty("refreshToken").GetString()!);
    }

    private async Task TriggerLockoutAsync(string ip, string email)
    {
        for (var i = 1; i <= LoginLockoutService.MaxFailedAttempts; i++)
        {
            using var res = await PostLoginAsync(ip, email, "Wrong@Password-123");
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        using var locked = await PostLoginAsync(ip, email, OldPassword);
        await ProblemAssert.IsAsync(locked, HttpStatusCode.Locked, "locked");
    }

    private Task<IssuedReset> RequestAndDispatchResetAsync(string email, string ip) =>
        RequestAndDispatchResetAsync(host.Api, host.Clock, host.Sender, email, ip);

    private static async Task<IssuedReset> RequestAndDispatchResetAsync(
        WebApplicationFactory<Program> api,
        FakeTimeProvider clock,
        SignupTests.RecordingEmailSender sender,
        string email,
        string ip)
    {
        using var client = api.CreateBffClient(clientIp: ip);
        using var res = await client.PostAsJsonAsync(
            "/api/auth/password-reset",
            new { email, turnstileToken = ValidTurnstileToken },
            Ct);
        Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        Assert.Empty(await res.Content.ReadAsByteArrayAsync(Ct));

        var countBefore = sender.Sent.Count;
        var dispatcher = api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);
        Assert.Equal(countBefore + 1, sender.Sent.Count);

        var message = sender.Sent[^1].Message;
        var token = ExtractResetTokenFromBoth(message);
        return new IssuedReset(token, message, clock.GetUtcNow());
    }

    private async Task DispatchAsync()
    {
        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);
    }

    [Fact]
    public async Task Hoan_tat_dat_lai_mat_khau_tra_dung_displayName_trong_user()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi, displayName: "Trần Minh Anh");
        var issued = await RequestAndDispatchResetAsync(user.Email, TestIpGenerator.NextIpv4());

        using var completeRes = await PostResetCompleteAsync(TestIpGenerator.NextIpv4(), issued.Token, NewPassword);
        Assert.Equal(HttpStatusCode.OK, completeRes.StatusCode);

        var body = await completeRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var userJson = body.GetProperty("user");
        var names = userJson.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal).ToArray();
        Assert.Equal(["displayName", "email", "id", "uiLanguage", "uiTheme"], names);
        Assert.Equal("Trần Minh Anh", userJson.GetProperty("displayName").GetString());
    }

    private Task<User> SeedUserAsync(
        string email,
        string password,
        UiLanguage language,
        AccountStatus status = AccountStatus.Active,
        UiTheme theme = UiTheme.System,
        string displayName = "Lộc") =>
        SeedUserInAsync(database.ApiConnectionString, email, password, language, status, theme, displayName);

    private static async Task<User> SeedUserInAsync(
        string connectionString,
        string email,
        string password,
        UiLanguage language,
        AccountStatus status = AccountStatus.Active,
        UiTheme theme = UiTheme.System,
        string displayName = "Lộc")
    {
        var hasher = new PasswordHasher<User>();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = BaseTime.AddDays(-1),
            DisplayName = displayName,
            SecurityStamp = SignupCrypto.GenerateSecurityStamp(),
            UiLanguage = language,
            UiTheme = theme,
            AiEnabled = true,
            Status = status,
            DeletionDueAt = status == AccountStatus.PendingDeletion ? BaseTime.AddDays(7) : null,
            CreatedAt = BaseTime.AddDays(-1),
            UpdatedAt = BaseTime.AddDays(-1),
        };
        user.PasswordHash = hasher.HashPassword(user, password);

        await using var db = DatabaseFixture.CreateContext(connectionString);
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private async Task SeedBr24OutboxAsync(string email, EmailKind kind, IPAddress ip, DateTimeOffset createdAt)
    {
        await using var db = database.CreateContext();
        // Seed ở trạng thái Expired để worker ở test khác không gửi nhầm (BR-24 chỉ lọc created_at và kind).
        db.EmailOutbox.Add(new OutboxEmail
        {
            Kind = kind,
            ToEmail = email,
            Language = UiLanguage.Vi,
            RequestIp = ip,
            Priority = EmailPolicy.Priority(kind),
            Status = EmailStatus.Expired,
            ScheduledFor = createdAt,
            ExpiresAt = createdAt.AddMinutes(30),
            CreatedAt = createdAt,
        });
        await db.SaveChangesAsync(Ct);
    }

    private static async Task SeedSentEmailsAsync(string connectionString, EmailKind kind, int count, DateTimeOffset sentAt)
    {
        await using var db = DatabaseFixture.CreateContext(connectionString);
        for (var i = 0; i < count; i++)
        {
            db.EmailOutbox.Add(new OutboxEmail
            {
                Kind = kind,
                ToEmail = $"seed-{Guid.NewGuid():N}@learnops.test",
                Language = UiLanguage.Vi,
                Priority = EmailPolicy.Priority(kind),
                Status = EmailStatus.Sent,
                SentAt = sentAt,
                ScheduledFor = sentAt,
                ExpiresAt = sentAt.AddHours(1),
                CreatedAt = sentAt,
            });
        }

        await db.SaveChangesAsync(Ct);
    }

    private static string ExtractResetTokenFromBoth(EmailMessage message)
    {
        var textMatch = ResetLinkRegex().Match(message.Text);
        Assert.True(textMatch.Success, $"Không tìm thấy link đặt lại trong bản text: {message.Text}");
        var htmlMatch = ResetLinkRegex().Match(message.Html);
        Assert.True(htmlMatch.Success, $"Không tìm thấy link đặt lại trong bản HTML: {message.Html}");
        Assert.Equal(textMatch.Groups[1].Value, htmlMatch.Groups[1].Value);
        return textMatch.Groups[1].Value;
    }

    private static string[] StableHeaders(HttpResponseMessage response) =>
        response.Headers
            .Where(h => !string.Equals(h.Key, "Date", StringComparison.OrdinalIgnoreCase))
            .OrderBy(h => h.Key, StringComparer.OrdinalIgnoreCase)
            .Select(h => $"{h.Key}: {string.Join(",", h.Value)}")
            .ToArray();

    private static string TokenSnapshot(OneTimeToken row) =>
        $"{row.Id}|{row.UserId}|{row.Purpose}|{Convert.ToHexString(row.TokenHash)}|{row.ExpiresAt:O}|{row.UsedAt:O}|{row.CreatedAt:O}";

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(host.Logs.Lines, StringComparison.Ordinal, secrets);

    private WebApplicationFactory<Program> CreateCustomHost(
        string connectionString,
        FakeTimeProvider? clock = null,
        SignupTests.RecordingEmailSender? sender = null,
        LogCollector? logs = null,
        IInterceptor? interceptor = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
            builder.UseSetting("Auth:CodeHmacKey", host.HmacKey);
            builder.UseSetting("App:PublicUrl", PublicUrl);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", connectionString);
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
                services.AddSingleton<TimeProvider>(clock ?? host.Clock);
                services.RemoveAll<ITurnstileVerifier>();
                services.AddSingleton<ITurnstileVerifier>(host.Turnstile);
                services.AddHttpClient<IPwnedPasswordChecker, HibpPasswordChecker>(
                        c => c.Timeout = HibpPasswordChecker.RequestTimeout)
                    .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(host.Hibp));
                services.RemoveAll<IEmailSender>();
                services.AddSingleton<IEmailSender>(sender ?? host.Sender);
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                if (interceptor is not null)
                {
                    services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
                }
            });
        });

    private static string NewEmail() => $"pr-{Guid.NewGuid():N}@learnops.test";

    private sealed record IssuedReset(string Token, EmailMessage Message, DateTimeOffset SentAt);

    public sealed class PasswordResetHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public ConfigurableTurnstile Turnstile { get; } = new();

        public CountingHibpHandler Hibp { get; } = new();

        public SignupTests.RecordingEmailSender Sender { get; } = new();

        public LogCollector Logs { get; } = new();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public SignupDatabase Db { get; private set; } = null!;

        public async ValueTask InitializeAsync()
        {
            Db = new SignupDatabase(database, await database.CreateSeparateDatabaseAsync());
            Turnstile.Logger = null;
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
                    services.AddSingleton<ITurnstileVerifier>(sp =>
                    {
                        Turnstile.Logger = sp.GetRequiredService<ILogger<ConfigurableTurnstile>>();
                        return Turnstile;
                    });
                    services.AddHttpClient<IPwnedPasswordChecker, HibpPasswordChecker>(
                            c => c.Timeout = HibpPasswordChecker.RequestTimeout)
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

    public sealed class ConfigurableTurnstile : ITurnstileVerifier
    {
        private TurnstileResult _result = TurnstileResult.Passed;
        private bool _logError;

        public ILogger<ConfigurableTurnstile>? Logger { get; set; }

        public void Reset()
        {
            _result = TurnstileResult.Passed;
            _logError = false;
        }

        public void SetFail()
        {
            _result = TurnstileResult.Failed;
            _logError = false;
        }

        public void SetServiceError()
        {
            _result = TurnstileResult.Unavailable;
            _logError = true;
        }

        public Task<TurnstileResult> VerifyAsync(string? token, IPAddress? remoteIp, CancellationToken cancellationToken = default)
        {
            if (_logError)
            {
                Logger?.LogWarning("Turnstile tạm lỗi trong test, cho qua yêu cầu");
            }

            return Task.FromResult(_result);
        }
    }

    public sealed class CountingHibpHandler : HttpMessageHandler
    {
        private int _calls;
        private Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _responder = EmptyOk;

        public int CallCount => Volatile.Read(ref _calls);

        public void Reset()
        {
            Interlocked.Exchange(ref _calls, 0);
            _responder = EmptyOk;
        }

        public void SetPwned(string password)
        {
#pragma warning disable CA5350
            var hex = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
            var suffix = hex[5..];
            _responder = (_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent($"{suffix}:123\r\n", Encoding.UTF8, "text/plain"),
            });
        }

        public void SetStatusCode(HttpStatusCode status) =>
            _responder = (_, _) => Task.FromResult(new HttpResponseMessage(status));

        public void SetOnRequest(Action onRequest) =>
            _responder = (_, _) =>
            {
                onRequest();
                return EmptyOk(null!, CancellationToken.None);
            };

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref _calls);
            return _responder(request, cancellationToken);
        }

        private static Task<HttpResponseMessage> EmptyOk(HttpRequestMessage _, CancellationToken __) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("", Encoding.UTF8, "text/plain"),
            });
    }

    private sealed class NonDisposingHandler(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        protected override void Dispose(bool disposing)
        {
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

    private sealed class Br24ResetRaceInterceptor(string connectionString, long lockKey, int totalRequests) : DbCommandInterceptor
    {
        private int _entered;
        private int _counted;
        private readonly TaskCompletionSource _allEntered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _allCounted = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly int _classId = unchecked((int)(lockKey >> 32));
        private readonly int _objId = unchecked((int)(lockKey & 0xFFFF_FFFF));

        public bool ObservedLockWait { get; private set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (IsEmailOutboxCountByEmail(command.CommandText))
            {
                var order = Interlocked.Increment(ref _entered);
                if (order == 1)
                {
                    try
                    {
                        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                        deadline.CancelAfter(TimeSpan.FromSeconds(5));
                        await using var conn = new NpgsqlConnection(connectionString);
                        await conn.OpenAsync(deadline.Token);
                        await using var cmd = new NpgsqlCommand(
                            "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND classid::int = @c AND objid::int = @o AND NOT granted)",
                            conn);
                        cmd.Parameters.AddWithValue("c", _classId);
                        cmd.Parameters.AddWithValue("o", _objId);

                        while (!_allEntered.Task.IsCompleted && !deadline.IsCancellationRequested)
                        {
                            if (await cmd.ExecuteScalarAsync(deadline.Token) is true)
                            {
                                ObservedLockWait = true;
                                break;
                            }

                            await Task.Yield();
                        }
                    }
                    finally
                    {
                        _release.TrySetResult();
                    }
                }
                else
                {
                    if (order == totalRequests)
                    {
                        _allEntered.TrySetResult();
                    }

                    using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                    deadline.CancelAfter(TimeSpan.FromSeconds(5));
                    await _release.Task.WaitAsync(deadline.Token);
                }
            }
            else if (!ObservedLockWait && _allEntered.Task.IsCompleted && IsInsertIntoEmailOutbox(command.CommandText))
            {
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                deadline.CancelAfter(TimeSpan.FromSeconds(5));
                await _allCounted.Task.WaitAsync(deadline.Token);
            }

            return result;
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (!ObservedLockWait && _allEntered.Task.IsCompleted && IsInsertIntoEmailOutbox(command.CommandText))
            {
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                deadline.CancelAfter(TimeSpan.FromSeconds(5));
                await _allCounted.Task.WaitAsync(deadline.Token);
            }

            return result;
        }

        public override ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            DbDataReader result,
            CancellationToken cancellationToken = default)
        {
            if (IsEmailOutboxCountByEmail(command.CommandText)
                && Interlocked.Increment(ref _counted) >= totalRequests)
            {
                _allCounted.TrySetResult();
            }

            return ValueTask.FromResult(result);
        }

        private static bool IsEmailOutboxCountByEmail(string sql) =>
            sql.Contains("count(*)", StringComparison.OrdinalIgnoreCase)
            && sql.Contains("email_outbox", StringComparison.OrdinalIgnoreCase)
            && sql.Contains("to_email", StringComparison.OrdinalIgnoreCase);

        private static bool IsInsertIntoEmailOutbox(string sql)
        {
            var normalized = sql.Replace("\"", string.Empty, StringComparison.Ordinal);
            return normalized.Contains("INSERT INTO email_outbox", StringComparison.OrdinalIgnoreCase)
                || normalized.Contains("INSERT INTO public.email_outbox", StringComparison.OrdinalIgnoreCase);
        }
    }

    private sealed class ResetLockWaitInterceptor(string connectionString) : DbCommandInterceptor
    {
        private readonly TaskCompletionSource _secondObserved = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public bool Armed { get; set; }

        public bool ObservedLockWait { get; private set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            // Request 1 đã khóa dòng one_time_tokens; tạm dừng tại UPDATE users để chờ request 2 vào chờ khóa DB.
            if (Armed
                && command.CommandText.Contains("UPDATE users", StringComparison.OrdinalIgnoreCase)
                && !ObservedLockWait)
            {
                using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await using var conn = new NpgsqlConnection(connectionString);
                await conn.OpenAsync(deadline.Token);
                while (!deadline.IsCancellationRequested)
                {
                    await using var cmd = new NpgsqlCommand(
                        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%one_time_tokens%')",
                        conn);
                    if (await cmd.ExecuteScalarAsync(deadline.Token) is true)
                    {
                        ObservedLockWait = true;
                        _secondObserved.TrySetResult();
                        break;
                    }

                    await Task.Delay(10, deadline.Token);
                }
            }

            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class SuppressUserUpdateInterceptor : DbCommandInterceptor
    {
        private int _triggered;

        public bool WasTriggered => Volatile.Read(ref _triggered) == 1;

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            var normalized = command.CommandText.Replace("\"", string.Empty, StringComparison.Ordinal);
            if (normalized.Contains("UPDATE users", StringComparison.OrdinalIgnoreCase))
            {
                Volatile.Write(ref _triggered, 1);
                return ValueTask.FromResult(InterceptionResult<int>.SuppressWithResult(0));
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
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
                throw new InvalidOperationException("Lỗi giả lập khi tạo phiên");
            }
        }
    }

    private sealed class StealClaimOnComposerTransactionInterceptor(
        string connectionString, Guid outboxId, DateTimeOffset newClaim) : DbTransactionInterceptor
    {
        private int _startedTransactions;

        public bool StoleClaim { get; private set; }

        public override async ValueTask<DbTransaction> TransactionStartedAsync(
            DbConnection connection,
            TransactionEndEventData eventData,
            DbTransaction result,
            CancellationToken cancellationToken = default)
        {
            // Giao dịch 1 là ClaimNextAsync; giao dịch 2 là ResetPasswordEmail.ComposeAsync.
            if (Interlocked.Increment(ref _startedTransactions) == 2)
            {
                await using var conn = new NpgsqlConnection(connectionString);
                await conn.OpenAsync(cancellationToken);
                await using var cmd = new NpgsqlCommand(
                    "UPDATE email_outbox SET status = 'sending', attempts = 2, claimed_until = @c WHERE id = @id",
                    conn);
                cmd.Parameters.AddWithValue("c", newClaim);
                cmd.Parameters.AddWithValue("id", outboxId);
                await cmd.ExecuteNonQueryAsync(cancellationToken);
                StoleClaim = true;
            }

            return result;
        }
    }

    [GeneratedRegex(@"https://learnops\.test/reset-password\?token=(pr_[A-Za-z0-9_-]+)")]
    private static partial Regex ResetLinkRegex();
}
