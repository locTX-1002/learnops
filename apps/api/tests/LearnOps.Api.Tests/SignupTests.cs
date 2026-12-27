using System.Data.Common;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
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

// FR-01, UC-01, BR-02, BR-24, BR-29, BR-37, BR-39, BR-40, BR-44, BR-45, BR-46, BR-47, NFR-07.
// TC-01 (1-2), TC-05, TC-05b, TC-05c, TC-79, TC-95, TC-106, TC-108, TC-110, TC-133 a-d, TC-134.
public sealed partial class SignupTests : IClassFixture<SignupTests.SignupApiHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);
    private const string PublicUrl = "https://learnops.test";
    private const string ValidTurnstileToken = "turnstile-ok-token";

    private readonly SignupDatabase database;
    private readonly SignupApiHost host;

    public SignupTests(SignupApiHost host)
    {
        this.database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
        host.Turnstile.SetPassAll();
        host.Sender.Sent.Clear();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC103_Ke_xau_dang_ky_bang_email_nguoi_khac_khong_tao_user_va_khong_dat_duoc_mat_khau()
    {
        // Đổi luồng xác minh email trước khi tạo user (BR-39) trong SignupService/SignupCompleteService thì đỏ.
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn);
            var victimEmail = NewEmail();
            var attackerIp = TestIpGenerator.NextIpv4();

            using var attackerClient = CreateBffClient(sepHost, attackerIp);
            using var signupRes = await attackerClient.PostAsJsonAsync(
                "/api/auth/signup",
                new { email = victimEmail, turnstileToken = ValidTurnstileToken, language = "vi" },
                Ct);
            Assert.Equal(HttpStatusCode.Accepted, signupRes.StatusCode);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == victimEmail, Ct));
            }

            // Chủ email nhận email đăng ký có link, mã 6 số và lời nhắc bỏ qua.
            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            var sent = sepHost.Sender.Sent.Single(x => x.Message.To == victimEmail).Message;
            var rawToken = SignupLinkRegex().Match(sent.Text).Groups[1].Value;
            var rawCode = SixDigitCodeRegex().Match(sent.Text).Groups[1].Value;
            Assert.StartsWith("sg_", rawToken, StringComparison.Ordinal);
            Assert.Equal(6, rawCode.Length);
            Assert.Contains("bỏ qua email này", sent.Text, StringComparison.Ordinal);

            // Kẻ xấu đoán sai mã và token giả đều thất bại, không tạo tài khoản.
            var wrongCode = rawCode == "000000" ? "111111" : "000000";
            using (var badCodeRes = await attackerClient.PostAsJsonAsync(
                       "/api/auth/signup/verify-code",
                       new { email = victimEmail, code = wrongCode },
                       Ct))
            {
                var body = await ProblemAssert.IsAsync(badCodeRes, HttpStatusCode.BadRequest, "invalid_code");
                Assert.Equal(4, body.GetProperty("attemptsLeft").GetInt32());
            }

            using (var badLinkRes = await attackerClient.PostAsJsonAsync(
                       "/api/auth/signup/complete",
                       new { linkToken = "sg_ke_xau_doan_sai", displayName = "Kẻ xấu", password = "Attacker@2026-Password" },
                       Ct))
            {
                await ProblemAssert.IsAsync(badLinkRes, HttpStatusCode.Gone, "link_expired");
            }

            using (var badTicketRes = await attackerClient.PostAsJsonAsync(
                       "/api/auth/signup/complete",
                       new { completionToken = "ct_ke_xau_doan_sai", displayName = "Kẻ xấu", password = "Attacker@2026-Password" },
                       Ct))
            {
                await ProblemAssert.IsAsync(badTicketRes, HttpStatusCode.Gone, "link_expired");
            }

            // Chủ email bỏ qua; quá 24 giờ link thật cũng hết hạn, không có dòng users nào được tạo.
            sepHost.Clock.SetUtcNow(BaseTime.AddHours(24).AddMinutes(1));
            using (var expiredLinkRes = await attackerClient.PostAsJsonAsync(
                       "/api/auth/signup/complete",
                       new { linkToken = rawToken, displayName = "Kẻ xấu", password = "Attacker@2026-Password" },
                       Ct))
            {
                await ProblemAssert.IsAsync(expiredLinkRes, HttpStatusCode.Gone, "link_expired");
            }

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == victimEmail, Ct));
                var reqRow = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == victimEmail, Ct);
                Assert.Null(reqRow.UsedAt);
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task TC01_Email_moi_tra_202_dung_2_truong_xep_signup_link_va_chua_tao_user()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();

        using var response = await PostSignupAsync(ip, email, ValidTurnstileToken, "vi");

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var properties = body.EnumerateObject().Select(p => p.Name).Order().ToArray();
        Assert.Equal(["codeExpiresAt", "resendAvailableAt"], properties);
        Assert.Equal(BaseTime.AddMinutes(15), body.GetProperty("codeExpiresAt").GetDateTimeOffset());
        Assert.Equal(BaseTime.AddSeconds(60), body.GetProperty("resendAvailableAt").GetDateTimeOffset());

        await using var db = database.CreateContext();
        var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email, Ct);
        Assert.Equal(EmailKind.SignupLink, outbox.Kind);
        Assert.Null(outbox.UserId);
        Assert.Equal(UiLanguage.Vi, outbox.Language);
        Assert.Equal(IPAddress.Parse(ip), outbox.RequestIp);
        Assert.Null(outbox.Payload);
        Assert.False(await db.Users.AsNoTracking().AnyAsync(u => u.Email == email, Ct));

        AssertLogsDoNotContain(email, ip, host.HmacKey);
        await ExpireOutboxForEmailsAsync(email);
    }

    [Fact]
    public async Task TC106_Link_va_ma_chi_tao_luc_gui_DB_chi_luu_hash_va_han_tinh_tu_luc_gui()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();

        using var response = await PostSignupAsync(ip, email, ValidTurnstileToken, "vi");
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

        // a) Trước khi worker chạy: chưa có signup_requests, outbox không chứa token hay mã.
        await using (var db = database.CreateContext())
        {
            Assert.False(await db.SignupRequests.AsNoTracking().AnyAsync(x => x.Email == email, Ct));
            var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email, Ct);
            Assert.Null(outbox.Payload);
            Assert.Null(outbox.LastError);
        }

        // Tua đồng hồ 5 phút giữa lúc xếp hàng và lúc worker gửi.
        var sendTime = BaseTime.AddMinutes(5);
        host.Clock.SetUtcNow(sendTime);

        // b) Chạy dispatcher thật với nơi gửi giả.
        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);

        var sent = host.Sender.Sent.Single(x => x.Message.To == email).Message;
        var tokenMatch = SignupLinkRegex().Match(sent.Text);
        var codeMatch = SixDigitCodeRegex().Match(sent.Text);
        Assert.True(tokenMatch.Success, $"Không tìm thấy link đăng ký trong email: {sent.Text}");
        Assert.True(codeMatch.Success, $"Không tìm thấy mã 6 số trong email: {sent.Text}");

        var rawToken = tokenMatch.Groups[1].Value;
        var rawCode = codeMatch.Groups[1].Value;
        Assert.StartsWith("sg_", rawToken, StringComparison.Ordinal);
        Assert.Contains($"{PublicUrl}/signup/set-password?token={rawToken}", sent.Html, StringComparison.Ordinal);
        Assert.Contains(rawCode, sent.Html, StringComparison.Ordinal);
        Assert.Contains("24 giờ", sent.Text, StringComparison.Ordinal);
        Assert.Contains("15 phút", sent.Text, StringComparison.Ordinal);
        Assert.Contains("bỏ qua email này", sent.Text, StringComparison.Ordinal);

        await using (var db = database.CreateContext())
        {
            var row = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == email, Ct);
            Assert.Equal(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken)), row.TokenHash);
            Assert.Equal(SignupCrypto.HashCode(host.HmacKeyBytes, row.Id, rawCode), row.CodeHash);
            Assert.NotEqual(SignupCrypto.HashCode(host.HmacKeyBytes, Guid.NewGuid(), rawCode), row.CodeHash);
            Assert.Equal(sendTime.AddHours(24), row.ExpiresAt);
            Assert.Equal(sendTime.AddMinutes(15), row.CodeExpiresAt);
            Assert.Equal(UiLanguage.Vi, row.Language);
            Assert.Equal(IPAddress.Parse(ip), row.RequestIp);

            var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email, Ct);
            Assert.Equal(EmailStatus.Sent, outbox.Status);
            Assert.Null(outbox.Payload);
        }

        AssertLogsDoNotContain(email, rawToken, rawCode, ip, host.HmacKey);
    }

    [Fact]
    public async Task TC05c_TC79_Email_da_co_tai_khoan_phan_hoi_y_het_email_moi_va_van_ghi_signup_requests_ngau_nhien()
    {
        var newEmail = NewEmail();
        var existingLower = NewEmail().ToLowerInvariant();
        var existingUpper = existingLower.ToUpperInvariant();
        var existingIp = TestIpGenerator.NextIpv4();
        var user = await AddUserAsync(existingLower);

        var existingLower2 = NewEmail().ToLowerInvariant();
        await AddUserAsync(existingLower2);

        using var newResponse = await PostSignupAsync(TestIpGenerator.NextIpv4(), newEmail, ValidTurnstileToken, "vi");
        using var existingResponse = await PostSignupAsync(existingIp, existingUpper, ValidTurnstileToken, "vi");
        // Tài khoản thứ 2 để kiểm hash ngẫu nhiên khác nhau giữa 2 lần tạo dòng giả.
        using var existingResponse2 = await PostSignupAsync(TestIpGenerator.NextIpv4(), existingLower2, ValidTurnstileToken, "vi");

        Assert.Equal(HttpStatusCode.Accepted, newResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, existingResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, existingResponse2.StatusCode);
        var newJson = await newResponse.Content.ReadAsStringAsync(Ct);
        var existingJson = await existingResponse.Content.ReadAsStringAsync(Ct);
        Assert.Equal(newJson, existingJson);

        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);

        var sent = host.Sender.Sent.Single(x => string.Equals(x.Message.To, existingUpper, StringComparison.OrdinalIgnoreCase)).Message;
        Assert.Contains($"{PublicUrl}/login", sent.Text, StringComparison.Ordinal);
        Assert.Contains($"{PublicUrl}/forgot-password", sent.Text, StringComparison.Ordinal);
        Assert.DoesNotContain("/signup/set-password", sent.Text, StringComparison.Ordinal);
        Assert.DoesNotContain("sg_", sent.Text, StringComparison.Ordinal);
        Assert.False(SixDigitCodeRegex().IsMatch(sent.Text), $"Email đã có tài khoản không được chứa mã 6 số: {sent.Text}");

        Assert.Contains($"{PublicUrl}/login", sent.Html, StringComparison.Ordinal);
        Assert.Contains($"{PublicUrl}/forgot-password", sent.Html, StringComparison.Ordinal);
        Assert.DoesNotContain("/signup/set-password", sent.Html, StringComparison.Ordinal);
        Assert.DoesNotContain("sg_", sent.Html, StringComparison.Ordinal);
        var htmlText = HtmlTagRegex().Replace(sent.Html, " ");
        Assert.False(SixDigitCodeRegex().IsMatch(htmlText), $"HTML email đã có tài khoản không được chứa mã 6 số: {htmlText}");

        await using var db = database.CreateContext();
        var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == existingLower, Ct);
        Assert.Equal(EmailKind.AlreadyRegistered, outbox.Kind);
        Assert.Equal(user.Id, outbox.UserId);

        var requestRow = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == existingLower, Ct);
        var requestRow2 = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == existingLower2, Ct);
        var zeroHash = new byte[32];
        Assert.All(new[] { requestRow, requestRow2 }, row =>
        {
            Assert.Equal(32, row.TokenHash.Length);
            Assert.Equal(32, row.CodeHash.Length);
            Assert.False(row.TokenHash.SequenceEqual(zeroHash));
            Assert.False(row.CodeHash.SequenceEqual(zeroHash));
            Assert.Equal(BaseTime.AddHours(24), row.ExpiresAt);
            Assert.Equal(BaseTime.AddMinutes(15), row.CodeExpiresAt);
            Assert.Equal(UiLanguage.Vi, row.Language);
        });
        Assert.Equal(IPAddress.Parse(existingIp), requestRow.RequestIp);
        Assert.False(requestRow.TokenHash.SequenceEqual(requestRow2.TokenHash));
        Assert.False(requestRow.CodeHash.SequenceEqual(requestRow2.CodeHash));
        Assert.Equal(1, await db.Users.AsNoTracking().CountAsync(u => u.Email == existingLower, Ct));

        AssertLogsDoNotContain(existingLower, existingUpper, host.HmacKey);
    }

    [Fact]
    public async Task TC05_Cung_email_gui_4_lan_trong_1_gio_deu_202_nhung_chi_xep_3_dong()
    {
        var email = NewEmail();

        for (var i = 0; i < 4; i++)
        {
            var emailVariant = i % 2 == 0 ? email.ToLowerInvariant() : email.ToUpperInvariant();
            using var response = await PostSignupAsync(TestIpGenerator.NextIpv4(), emailVariant, ValidTurnstileToken);
            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        }

        await using var db = database.CreateContext();
        var count = await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == email, Ct);
        Assert.Equal(3, count);
        await ExpireOutboxForEmailsAsync(email);
    }

    [Fact]
    public async Task Hai_request_cung_email_song_song_khi_da_co_2_dong_chi_them_1_dong()
    {
        var email = NewEmail();
        await SeedOutboxAsync(EmailKind.SignupLink, email, IPAddress.Parse(TestIpGenerator.NextIpv4()), BaseTime.AddMinutes(-10), 2);

        // Chặn tại câu COUNT(*) của email_outbox để ép 2 request đua nhau tất định (không sleep mù).
        var lockKey = SignupCrypto.AdvisoryLockKey(SignupService.OutboxLockScope, email);
        var interceptor = new Br24RaceInterceptor(database.ApiConnectionString, lockKey);
        await using var raceHost = CreateCustomHost(
            database.ApiConnectionString,
            configureDb: options => options.AddInterceptors(interceptor));

        using var client1 = CreateBffClient(raceHost, TestIpGenerator.NextIpv4());
        using var client2 = CreateBffClient(raceHost, TestIpGenerator.NextIpv4());

        var t1 = client1.PostAsJsonAsync("/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);
        var t2 = client2.PostAsJsonAsync("/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);
        var responses = await Task.WhenAll(t1, t2);

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.Accepted, r.StatusCode));
        foreach (var r in responses)
        {
            r.Dispose();
        }

        await using var db = database.CreateContext();
        var total = await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == email, Ct);
        Assert.Equal(3, total);
        Assert.True(interceptor.ObservedLockWait, "Kỳ vọng request thứ 2 phải chờ pg_advisory_xact_lock.");
        await ExpireOutboxForEmailsAsync(email);
    }

    [Fact]
    public async Task TC05b_Da_co_10_dong_outbox_trong_gio_cung_IPv4_thi_202_nhung_khong_them_dong()
    {
        var ip = TestIpGenerator.NextIpv4();
        var parsedIp = IPAddress.Parse(ip);
        await SeedOutboxAsync(EmailKind.SignupLink, NewEmail(), parsedIp, BaseTime.AddMinutes(-20), 5);
        await SeedOutboxAsync(EmailKind.AlreadyRegistered, NewEmail(), parsedIp, BaseTime.AddMinutes(-15), 2);
        await SeedOutboxAsync(EmailKind.ResetPassword, NewEmail(), parsedIp, BaseTime.AddMinutes(-5), 3);

        var newEmail = NewEmail();
        using var response = await PostSignupAsync(ip, newEmail, ValidTurnstileToken);
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

        await using var db = database.CreateContext();
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == newEmail, Ct));
    }

    [Fact]
    public async Task TC110_Da_co_10_dong_outbox_cung_dai_IPv6_64_thi_chan_nhung_dai_khac_van_them_dong()
    {
        var prefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        var otherPrefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        while (otherPrefix == prefix)
        {
            otherPrefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        }

        await SeedOutboxAsync(EmailKind.ResetPassword, NewEmail(), IPAddress.Parse($"{prefix}::1"), BaseTime.AddMinutes(-10), 10);

        var blockedEmail = NewEmail();
        using var blockedResponse = await PostSignupAsync($"{prefix}::99", blockedEmail, ValidTurnstileToken);
        Assert.Equal(HttpStatusCode.Accepted, blockedResponse.StatusCode);

        var allowedEmail = NewEmail();
        using var allowedResponse = await PostSignupAsync($"{otherPrefix}::1", allowedEmail, ValidTurnstileToken);
        Assert.Equal(HttpStatusCode.Accepted, allowedResponse.StatusCode);

        await using var db = database.CreateContext();
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == blockedEmail, Ct));
        Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == allowedEmail, Ct));
        await ExpireOutboxForEmailsAsync(blockedEmail, allowedEmail);
    }

    [Fact]
    public async Task TC108_Cung_IP_qua_5_lan_trong_1_gio_lan_6_tra_429_va_khong_ghi_outbox()
    {
        var ip = TestIpGenerator.NextIpv4();
        var sixthEmail = NewEmail();
        var emails = new List<string>();

        for (var i = 0; i < 5; i++)
        {
            var email = NewEmail();
            emails.Add(email);
            using var ok = await PostSignupAsync(ip, email, ValidTurnstileToken);
            Assert.Equal(HttpStatusCode.Accepted, ok.StatusCode);
        }

        using var rejected = await PostSignupAsync(ip, sixthEmail, ValidTurnstileToken);
        var body = await ProblemAssert.IsAsync(rejected, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() > 0);
        Assert.True(int.Parse(rejected.Headers.GetValues("Retry-After").Single()) > 0);

        await using var db = database.CreateContext();
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == sixthEmail, Ct));
        await ExpireOutboxForEmailsAsync([.. emails]);
    }

    [Fact]
    public async Task TC108_IPv6_cung_dai_64_dung_chung_gioi_han_5_lan_moi_gio()
    {
        var prefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        var emails = new List<string>();
        for (var i = 0; i < 5; i++)
        {
            var email = NewEmail();
            emails.Add(email);
            using var ok = await PostSignupAsync($"{prefix}::{i + 1:x}", email, ValidTurnstileToken);
            Assert.Equal(HttpStatusCode.Accepted, ok.StatusCode);
        }

        using var rejected = await PostSignupAsync($"{prefix}::ffff", NewEmail(), ValidTurnstileToken);
        await ProblemAssert.IsAsync(rejected, HttpStatusCode.TooManyRequests, "rate_limited");
        await ExpireOutboxForEmailsAsync([.. emails]);
    }

    [Theory]
    [InlineData(null, null, "email")]
    [InlineData("", null, "email")]
    [InlineData("khong-phai-email", null, "email")]
    [InlineData("email-dai", null, "email")]
    [InlineData("hop-le@learnops.test", "fr", "language")]
    public async Task Du_lieu_sai_tra_400_dung_truong_va_khong_ghi_outbox(string? email, string? language, string expectedField)
    {
        if (email == "email-dai")
        {
            email = new string('a', 241) + "@learnops.test"; // 255 ký tự > 254, vẫn đúng dạng email
        }

        var ip = TestIpGenerator.NextIpv4();
        using var response = await PostSignupAsync(ip, email, ValidTurnstileToken, language);
        var body = await ProblemAssert.IsAsync(response, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty(expectedField, out _), $"Thiếu lỗi trường {expectedField}: {body}");

        if (!string.IsNullOrEmpty(email))
        {
            await using var db = database.CreateContext();
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));
        }
    }

    [Fact]
    public async Task TC133_a_b_c_d_Turnstile_bat_buoc_va_Unavailable_thi_cho_qua_co_log()
    {
        host.Turnstile.SetAcceptOnly(ValidTurnstileToken);

        // a) Token hợp lệ -> 202, có outbox.
        var okEmail = NewEmail();
        using (var ok = await PostSignupAsync(TestIpGenerator.NextIpv4(), okEmail, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, ok.StatusCode);
        }

        // b) Token trượt -> 403 turnstile_required, không outbox, không signup_requests.
        var badEmail = NewEmail();
        using (var bad = await PostSignupAsync(TestIpGenerator.NextIpv4(), badEmail, "wrong-token"))
        {
            await ProblemAssert.IsAsync(bad, HttpStatusCode.Forbidden, "turnstile_required");
        }

        // c) Không token -> 403 turnstile_required, không outbox, không signup_requests.
        var missingEmail = NewEmail();
        using (var missing = await PostSignupAsync(TestIpGenerator.NextIpv4(), missingEmail, null))
        {
            await ProblemAssert.IsAsync(missing, HttpStatusCode.Forbidden, "turnstile_required");
        }

        // d) Turnstile Unavailable -> 202, có outbox, có log cảnh báo.
        var logsBefore = host.Logs.Lines.Count;
        host.Turnstile.SetHttpStatus(HttpStatusCode.ServiceUnavailable);
        var failOpenEmail = NewEmail();
        using (var failOpen = await PostSignupAsync(TestIpGenerator.NextIpv4(), failOpenEmail, "any-token"))
        {
            Assert.Equal(HttpStatusCode.Accepted, failOpen.StatusCode);
        }

        Assert.Contains(
            host.Logs.Lines.Skip(logsBefore),
            line => line.Contains("Turnstile", StringComparison.OrdinalIgnoreCase));

        await using var db = database.CreateContext();
        Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == okEmail, Ct));
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == badEmail, Ct));
        Assert.False(await db.SignupRequests.AsNoTracking().AnyAsync(x => x.Email == badEmail, Ct));
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == missingEmail, Ct));
        Assert.False(await db.SignupRequests.AsNoTracking().AnyAsync(x => x.Email == missingEmail, Ct));
        Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == failOpenEmail, Ct));
        await ExpireOutboxForEmailsAsync(okEmail, failOpenEmail);
    }

    [Fact]
    public async Task TC95_Du_cho_MaxAccounts_ca_email_moi_va_email_da_co_deu_403_cung_JSON()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn, maxAccounts: 3);
            var existingEmail = NewEmail();
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                for (var i = 0; i < 3; i++)
                {
                    db.Users.Add(NewUser(i == 0 ? existingEmail : NewEmail()));
                }

                await db.SaveChangesAsync(Ct);
            }

            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using var resNew = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email = NewEmail(), turnstileToken = ValidTurnstileToken }, Ct);
            using var resExisting = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email = existingEmail, turnstileToken = ValidTurnstileToken }, Ct);

            var bodyNew = await ProblemAssert.IsAsync(resNew, HttpStatusCode.Forbidden, "signup_closed");
            var bodyExisting = await ProblemAssert.IsAsync(resExisting, HttpStatusCode.Forbidden, "signup_closed");
            Assert.Equal(WithoutTraceId(bodyNew), WithoutTraceId(bodyExisting));

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.Empty(await db.EmailOutbox.AsNoTracking().ToListAsync(Ct));
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task TC134_Het_70_email_dang_ky_hom_nay_tra_429_va_retryAfterSeconds_den_00_UTC()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn);
            await SeedSentAsync(sepConn, EmailKind.SignupLink, 70, BaseTime.AddHours(-1));

            var logsBefore = sepHost.Logs.Lines.Count;
            var email = NewEmail();
            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using var response = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);

            var body = await ProblemAssert.IsAsync(response, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
            var expectedSeconds = (int)(new DateTimeOffset(BaseTime.UtcDateTime.Date.AddDays(1), TimeSpan.Zero) - BaseTime).TotalSeconds;
            Assert.Equal(expectedSeconds, body.GetProperty("retryAfterSeconds").GetInt32());
            Assert.Equal(expectedSeconds, int.Parse(response.Headers.GetValues("Retry-After").Single()));

            await using var db = DatabaseFixture.CreateContext(sepConn);
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));

            var newLogs = sepHost.Logs.Lines.Skip(logsBefore).ToList();
            Assert.Contains(newLogs, line => line.Contains("hạn mức", StringComparison.OrdinalIgnoreCase));
            Assert.DoesNotContain(newLogs, line => line.Contains(email, StringComparison.Ordinal));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task Het_100_email_hom_nay_tra_429_email_quota_exhausted()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn);
            await SeedSentAsync(sepConn, EmailKind.NewDevice, 100, BaseTime.AddHours(-1));

            var email = NewEmail();
            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using var response = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);

            var body = await ProblemAssert.IsAsync(response, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
            var expectedSeconds = (int)(new DateTimeOffset(BaseTime.UtcDateTime.Date.AddDays(1), TimeSpan.Zero) - BaseTime).TotalSeconds;
            Assert.Equal(expectedSeconds, body.GetProperty("retryAfterSeconds").GetInt32());
            Assert.Equal(expectedSeconds, int.Parse(response.Headers.GetValues("Retry-After").Single()));

            await using var db = DatabaseFixture.CreateContext(sepConn);
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task Het_han_muc_thang_tra_429_retryAfterSeconds_den_dau_thang_sau()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn);
            await SeedSentAsync(sepConn, EmailKind.NewDevice, 2_900, BaseTime.AddDays(-5));

            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using var response = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email = NewEmail(), turnstileToken = ValidTurnstileToken }, Ct);

            var body = await ProblemAssert.IsAsync(response, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
            var nextMonth = new DateTimeOffset(BaseTime.UtcDateTime.Year, BaseTime.UtcDateTime.Month, 1, 0, 0, 0, TimeSpan.Zero).AddMonths(1);
            var expectedSeconds = (int)(nextMonth - BaseTime).TotalSeconds;
            Assert.Equal(expectedSeconds, body.GetProperty("retryAfterSeconds").GetInt32());
            Assert.Equal(expectedSeconds, int.Parse(response.Headers.GetValues("Retry-After").Single()));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task Gui_lai_vo_hieu_ma_cu_giu_link_cu_va_chep_bo_dem_sang_dong_moi()
    {
        var email = NewEmail();
        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();

        // Lần 1 gửi lúc BaseTime.
        using (var r1 = await PostSignupAsync(TestIpGenerator.NextIpv4(), email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, r1.StatusCode);
        }

        await dispatcher.DispatchDueAsync(Ct);

        var lockedUntil = BaseTime.AddMinutes(15);
        var failsSince = BaseTime.AddMinutes(-30);
        Guid firstId;
        DateTimeOffset firstLinkExpires;
        await using (var db = database.CreateContext())
        {
            var first = await db.SignupRequests.SingleAsync(x => x.Email == email, Ct);
            firstId = first.Id;
            firstLinkExpires = first.ExpiresAt;
            first.CodeAttempts = 3;
            first.CodeFails24h = 4;
            first.CodeFailsSince = failsSince;
            first.CodeLockedUntil = lockedUntil;
            await db.SaveChangesAsync(Ct);
        }

        // Lần 2 gửi lúc BaseTime + 2 phút (khi khóa và cửa sổ 24h vẫn còn hạn).
        var secondTime = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(secondTime);
        using (var r2 = await PostSignupAsync(TestIpGenerator.NextIpv4(), email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, r2.StatusCode);
        }

        await dispatcher.DispatchDueAsync(Ct);

        var sentEmails = host.Sender.Sent
            .Where(x => string.Equals(x.Message.To, email, StringComparison.OrdinalIgnoreCase))
            .ToList();
        Assert.Equal(2, sentEmails.Count);
        var secondSent = sentEmails[1].Message;
        var tokenMatch2 = SignupLinkRegex().Match(secondSent.Text);
        var codeMatch2 = SixDigitCodeRegex().Match(secondSent.Text);
        Assert.True(tokenMatch2.Success, $"Không tìm thấy link đăng ký trong email lần 2: {secondSent.Text}");
        Assert.True(codeMatch2.Success, $"Không tìm thấy mã 6 số trong email lần 2: {secondSent.Text}");
        var rawToken2 = tokenMatch2.Groups[1].Value;
        var rawCode2 = codeMatch2.Groups[1].Value;

        await using (var db = database.CreateContext())
        {
            var rows = await db.SignupRequests.AsNoTracking()
                .Where(x => x.Email == email)
                .OrderBy(x => x.CreatedAt)
                .ThenBy(x => x.Id)
                .ToListAsync(Ct);
            Assert.Equal(2, rows.Count);

            var oldRow = rows[0];
            var newRow = rows[1];
            Assert.Equal(firstId, oldRow.Id);
            Assert.Equal(secondTime, oldRow.CodeExpiresAt);
            Assert.Equal(firstLinkExpires, oldRow.ExpiresAt);

            Assert.Equal((short)3, newRow.CodeAttempts);
            Assert.Equal((short)4, newRow.CodeFails24h);
            Assert.Equal(failsSince, newRow.CodeFailsSince);
            Assert.Equal(lockedUntil, newRow.CodeLockedUntil);

            Assert.Equal(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken2)), newRow.TokenHash);
            Assert.Equal(SignupCrypto.HashCode(host.HmacKeyBytes, newRow.Id, rawCode2), newRow.CodeHash);
            Assert.False(oldRow.TokenHash.SequenceEqual(newRow.TokenHash));
            Assert.False(oldRow.CodeHash.SequenceEqual(newRow.CodeHash));
        }
    }

    [Fact]
    public async Task Dong_cu_het_han_khoa_va_het_cua_so_24h_thi_reset_bo_dem_khi_chep()
    {
        var email = NewEmail();
        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();

        using (var r1 = await PostSignupAsync(TestIpGenerator.NextIpv4(), email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, r1.StatusCode);
        }

        await dispatcher.DispatchDueAsync(Ct);

        await using (var db = database.CreateContext())
        {
            var first = await db.SignupRequests.SingleAsync(x => x.Email == email, Ct);
            first.CodeAttempts = 5;
            first.CodeLockedUntil = BaseTime.AddMinutes(15);
            first.CodeFails24h = 5;
            first.CodeFailsSince = BaseTime.AddHours(-25);
            await db.SaveChangesAsync(Ct);
        }

        // Tua tới sau thời điểm hết khóa 15 phút (và cửa sổ 24 giờ đã quá hạn).
        host.Clock.SetUtcNow(BaseTime.AddMinutes(16));
        using (var r2 = await PostSignupAsync(TestIpGenerator.NextIpv4(), email, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, r2.StatusCode);
        }

        await dispatcher.DispatchDueAsync(Ct);

        await using (var db = database.CreateContext())
        {
            var rows = await db.SignupRequests.AsNoTracking()
                .Where(x => x.Email == email)
                .OrderByDescending(x => x.CreatedAt)
                .ThenByDescending(x => x.Id)
                .ToListAsync(Ct);
            Assert.Equal(2, rows.Count);
            Assert.Equal((short)0, rows[0].CodeAttempts);
            Assert.Null(rows[0].CodeLockedUntil);
            Assert.Equal((short)0, rows[0].CodeFails24h);
            Assert.Null(rows[0].CodeFailsSince);
        }
    }

    [Fact]
    public async Task Email_tieng_Anh_gui_noi_dung_tieng_Anh_va_luu_language_en()
    {
        var email = NewEmail();

        using var response = await PostSignupAsync(TestIpGenerator.NextIpv4(), email, ValidTurnstileToken, "en");
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);

        var sent = host.Sender.Sent.Single(x => x.Message.To == email).Message;
        Assert.Contains("Verify your email", sent.Subject, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("24 hours", sent.Text, StringComparison.Ordinal);
        Assert.Contains("15 minutes", sent.Text, StringComparison.Ordinal);
        Assert.Contains("ignore this email", sent.Text, StringComparison.OrdinalIgnoreCase);

        await using var db = database.CreateContext();
        var row = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == email, Ct);
        Assert.Equal(UiLanguage.En, row.Language);
    }

    [Fact]
    public async Task EmailDispatcher_co_lap_scope_khi_SaveChanges_email_1_loi_thi_email_2_van_gui_va_khong_ro_entity()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var email1 = NewEmail();
            var email2 = NewEmail();
            var interceptor = new FailOnceOnSaveInterceptor(email1);
            await using var sepHost = CreateCustomHost(
                sepConn,
                configureDb: options => options.AddInterceptors(interceptor));

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                db.EmailOutbox.Add(new OutboxEmail
                {
                    Kind = EmailKind.SignupLink,
                    ToEmail = email1,
                    Language = UiLanguage.Vi,
                    Priority = EmailPolicy.Priority(EmailKind.SignupLink),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime.AddSeconds(-2),
                    ExpiresAt = BaseTime.AddHours(24),
                    CreatedAt = BaseTime.AddSeconds(-2),
                });
                db.EmailOutbox.Add(new OutboxEmail
                {
                    Kind = EmailKind.SignupLink,
                    ToEmail = email2,
                    Language = UiLanguage.En,
                    Priority = EmailPolicy.Priority(EmailKind.SignupLink),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime.AddSeconds(-1),
                    ExpiresAt = BaseTime.AddHours(24),
                    CreatedAt = BaseTime.AddSeconds(-1),
                });
                await db.SaveChangesAsync(Ct);
            }

            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            Assert.True(interceptor.FailedOnce, "Interceptor phải kích hoạt lỗi SaveChanges ở email 1.");
            Assert.DoesNotContain(sepHost.Sender.Sent, s => s.Message.To == email1);
            Assert.Single(sepHost.Sender.Sent, s => s.Message.To == email2);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var outbox1 = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email1, Ct);
                Assert.Equal(EmailStatus.Queued, outbox1.Status);
                Assert.Equal(1, outbox1.Attempts);
                Assert.Equal(nameof(InvalidOperationException), outbox1.LastError);

                var outbox2 = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email2, Ct);
                Assert.Equal(EmailStatus.Sent, outbox2.Status);
                Assert.Equal(1, outbox2.Attempts);

                Assert.False(await db.SignupRequests.AsNoTracking().AnyAsync(x => x.Email == email1, Ct));
                var req2 = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == email2, Ct);
                Assert.Equal(UiLanguage.En, req2.Language);
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task IPv4_mapped_IPv6_qua_HTTP_va_service_luu_IPv4_va_dem_chung_BR24()
    {
        // a) Qua HTTP pipeline (InternalKeyMiddleware -> SignupService).
        var ipv4 = TestIpGenerator.NextIpv4();
        var mapped = $"::ffff:{ipv4}";
        await SeedOutboxAsync(EmailKind.SignupLink, NewEmail(), IPAddress.Parse(ipv4), BaseTime.AddMinutes(-10), 9);

        var tenthEmail = NewEmail();
        var eleventhEmail = NewEmail();
        using (var res10 = await PostSignupAsync(mapped, tenthEmail, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res10.StatusCode);
        }

        using (var res11 = await PostSignupAsync(mapped, eleventhEmail, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res11.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var outbox10 = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == tenthEmail, Ct);
            Assert.Equal(IPAddress.Parse(ipv4), outbox10.RequestIp);
            Assert.Equal(System.Net.Sockets.AddressFamily.InterNetwork, outbox10.RequestIp!.AddressFamily);
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == eleventhEmail, Ct));
        }

        // b) Gọi trực tiếp SignupService với IPv4-mapped IPv6 (bỏ qua InternalKeyMiddleware).
        var ipv4Direct = TestIpGenerator.NextIpv4();
        var mappedDirect = IPAddress.Parse($"::ffff:{ipv4Direct}");
        await SeedOutboxAsync(EmailKind.SignupLink, NewEmail(), IPAddress.Parse(ipv4Direct), BaseTime.AddMinutes(-10), 9);

        var direct10 = NewEmail();
        var direct11 = NewEmail();
        await using (var scope = host.Api.Services.CreateAsyncScope())
        {
            var service = scope.ServiceProvider.GetRequiredService<SignupService>();
            var r10 = await service.RequestSignupAsync(direct10, UiLanguage.Vi, ValidTurnstileToken, mappedDirect, Ct);
            var r11 = await service.RequestSignupAsync(direct11, UiLanguage.Vi, ValidTurnstileToken, mappedDirect, Ct);
            Assert.Equal(SignupFailureKind.None, r10.Failure);
            Assert.Equal(SignupFailureKind.None, r11.Failure);
        }

        await using (var db = database.CreateContext())
        {
            var outboxDirect10 = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == direct10, Ct);
            Assert.Equal(IPAddress.Parse(ipv4Direct), outboxDirect10.RequestIp);
            Assert.Equal(System.Net.Sockets.AddressFamily.InterNetwork, outboxDirect10.RequestIp!.AddressFamily);
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == direct11, Ct));
        }

        await ExpireOutboxForEmailsAsync(tenthEmail, direct10);
    }

    [Fact]
    public async Task Hai_composer_song_song_cung_email_chi_1_ma_hieu_luc_va_chep_bo_dem_dung()
    {
        var email = NewEmail();
        var failsSince = BaseTime.AddMinutes(-30);
        var lockedUntil = BaseTime.AddMinutes(15);

        await using (var db = database.CreateContext())
        {
            db.SignupRequests.Add(new SignupRequest
            {
                Id = Guid.CreateVersion7(),
                Email = email,
                TokenHash = SignupCrypto.HashRandomToken(),
                CodeHash = SignupCrypto.HashRandomCode(host.HmacKeyBytes),
                CodeAttempts = 3,
                CodeFails24h = 4,
                CodeFailsSince = failsSince,
                CodeLockedUntil = lockedUntil,
                CodeExpiresAt = BaseTime.AddMinutes(10),
                ExpiresAt = BaseTime.AddHours(23),
                Language = UiLanguage.Vi,
                RequestIp = IPAddress.Parse(TestIpGenerator.NextIpv4()),
                CreatedAt = BaseTime.AddMinutes(-5),
            });
            await db.SaveChangesAsync(Ct);
        }

        var lockKey = SignupCrypto.AdvisoryLockKey(SignupRequestFactory.RequestLockScope, email);
        var interceptor = new SignupRequestRaceInterceptor(database.ApiConnectionString, lockKey);
        await using var raceHost = CreateCustomHost(
            database.ApiConnectionString,
            configureDb: options => options.AddInterceptors(interceptor));

        var claimedUntil = BaseTime.AddMinutes(2);
        var outbox1 = new OutboxEmail
        {
            Id = Guid.CreateVersion7(),
            Kind = EmailKind.SignupLink,
            ToEmail = email,
            Language = UiLanguage.Vi,
            Priority = EmailPolicy.Priority(EmailKind.SignupLink),
            Status = EmailStatus.Sending,
            Attempts = 1,
            ClaimedUntil = claimedUntil,
            ScheduledFor = BaseTime,
            ExpiresAt = BaseTime.AddHours(24),
            CreatedAt = BaseTime,
        };
        var outbox2 = new OutboxEmail
        {
            Id = Guid.CreateVersion7(),
            Kind = EmailKind.SignupLink,
            ToEmail = email,
            Language = UiLanguage.Vi,
            Priority = EmailPolicy.Priority(EmailKind.SignupLink),
            Status = EmailStatus.Sending,
            Attempts = 1,
            ClaimedUntil = claimedUntil,
            ScheduledFor = BaseTime,
            ExpiresAt = BaseTime.AddHours(24),
            CreatedAt = BaseTime,
        };
        await using (var db = database.CreateContext())
        {
            db.EmailOutbox.AddRange(outbox1, outbox2);
            await db.SaveChangesAsync(Ct);
        }

        var queued1 = new QueuedEmail(outbox1.Id, EmailKind.SignupLink, email, null, IPAddress.Parse(TestIpGenerator.NextIpv4()), null, UiLanguage.Vi, claimedUntil);
        var queued2 = new QueuedEmail(outbox2.Id, EmailKind.SignupLink, email, null, IPAddress.Parse(TestIpGenerator.NextIpv4()), null, UiLanguage.Vi, claimedUntil);

        async Task RunComposeAsync(QueuedEmail queued)
        {
            await using var scope = raceHost.Services.CreateAsyncScope();
            var factory = scope.ServiceProvider.GetRequiredService<SignupRequestFactory>();
            await factory.CreateAsync(queued, isRealSignup: true, Ct);
        }

        await Task.WhenAll(RunComposeAsync(queued1), RunComposeAsync(queued2));

        await using (var db = database.CreateContext())
        {
            var allRows = await db.SignupRequests.AsNoTracking()
                .Where(x => x.Email == email)
                .OrderBy(x => x.CreatedAt)
                .ThenBy(x => x.Id)
                .ToListAsync(Ct);
            var createdByComposers = allRows.Where(x => x.CreatedAt == BaseTime).ToList();

            Assert.Equal(2, createdByComposers.Count);
            Assert.Single(allRows, r => r.CodeExpiresAt > BaseTime);
            Assert.All(createdByComposers, r =>
            {
                Assert.Equal((short)3, r.CodeAttempts);
                Assert.Equal((short)4, r.CodeFails24h);
                Assert.Equal(failsSince, r.CodeFailsSince);
                Assert.Equal(lockedUntil, r.CodeLockedUntil);
            });
        }

        Assert.True(interceptor.ObservedLockWait, "Kỳ vọng composer thứ 2 phải chờ pg_advisory_xact_lock.");
        await ExpireOutboxForEmailsAsync(email);
    }

    [Fact]
    public async Task BR24_email_bien_2_dong_trong_gio_va_3_dong_o_61_phut_truoc_van_xep_duoc()
    {
        var email2InWindow = NewEmail();
        await SeedOutboxAsync(EmailKind.SignupLink, email2InWindow, IPAddress.Parse(TestIpGenerator.NextIpv4()), BaseTime.AddMinutes(-59), 2);
        using (var res = await PostSignupAsync(TestIpGenerator.NextIpv4(), email2InWindow, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        }

        var email3Expired = NewEmail();
        await SeedOutboxAsync(EmailKind.SignupLink, email3Expired, IPAddress.Parse(TestIpGenerator.NextIpv4()), BaseTime.AddMinutes(-61), 3);
        using (var res = await PostSignupAsync(TestIpGenerator.NextIpv4(), email3Expired, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        }

        await using var db = database.CreateContext();
        Assert.Equal(3, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == email2InWindow, Ct));
        Assert.Equal(4, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.ToEmail == email3Expired, Ct));
        await ExpireOutboxForEmailsAsync(email2InWindow, email3Expired);
    }

    [Fact]
    public async Task BR24_IP_bien_9_dong_trong_gio_va_10_dong_o_61_phut_truoc_van_xep_duoc()
    {
        var ip9 = TestIpGenerator.NextIpv4();
        await SeedOutboxAsync(EmailKind.SignupLink, NewEmail(), IPAddress.Parse(ip9), BaseTime.AddMinutes(-59), 9);
        var email9 = NewEmail();
        using (var res = await PostSignupAsync(ip9, email9, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        }

        var ipExpired = TestIpGenerator.NextIpv4();
        await SeedOutboxAsync(EmailKind.ResetPassword, NewEmail(), IPAddress.Parse(ipExpired), BaseTime.AddMinutes(-61), 10);
        var emailExpired = NewEmail();
        using (var res = await PostSignupAsync(ipExpired, emailExpired, ValidTurnstileToken))
        {
            Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        }

        await using var db = database.CreateContext();
        Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email9, Ct));
        Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == emailExpired, Ct));
        await ExpireOutboxForEmailsAsync(email9, emailExpired);
    }

    [Fact]
    public async Task BR37_Con_1_cho_MaxAccounts_tru_1_van_tra_202_va_xep_outbox()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn, maxAccounts: 3);
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                db.Users.Add(NewUser(NewEmail()));
                db.Users.Add(NewUser(NewEmail()));
                await db.SaveChangesAsync(Ct);
            }

            var email = NewEmail();
            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using var response = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);

            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task CreateCustomHost_mac_dinh_khong_chan_403_khi_DB_co_50_user()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                for (var i = 0; i < 50; i++)
                {
                    db.Users.Add(NewUser(NewEmail()));
                }

                await db.SaveChangesAsync(Ct);
            }

            await using var customHost = CreateCustomHost(sepConn);
            var email = NewEmail();
            using var client = CreateBffClient(customHost, TestIpGenerator.NextIpv4());
            using var response = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);

            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task BR29_69_email_dang_ky_van_202_va_AlreadyRegistered_tinh_chung_tran_70()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            await using var sepHost = CreateCustomHost(sepConn);
            await SeedSentAsync(sepConn, EmailKind.SignupLink, 69, BaseTime.AddHours(-1));

            var allowedEmail = NewEmail();
            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());
            using (var res69 = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email = allowedEmail, turnstileToken = ValidTurnstileToken }, Ct))
            {
                Assert.Equal(HttpStatusCode.Accepted, res69.StatusCode);
            }

            await SeedSentAsync(sepConn, EmailKind.AlreadyRegistered, 1, BaseTime.AddMinutes(-30));

            var blockedEmail = NewEmail();
            using (var res70 = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email = blockedEmail, turnstileToken = ValidTurnstileToken }, Ct))
            {
                await ProblemAssert.IsAsync(res70, HttpStatusCode.TooManyRequests, "email_quota_exhausted");
            }

            await using var db = DatabaseFixture.CreateContext(sepConn);
            Assert.True(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == allowedEmail, Ct));
            Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == blockedEmail, Ct));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task CopyCounters_bien_LockedUntil_bang_now_va_FailsSince_24h_bang_now_deu_reset()
    {
        var email = NewEmail();
        await using (var db = database.CreateContext())
        {
            db.SignupRequests.Add(new SignupRequest
            {
                Id = Guid.CreateVersion7(),
                Email = email,
                TokenHash = SignupCrypto.HashRandomToken(),
                CodeHash = SignupCrypto.HashRandomCode(host.HmacKeyBytes),
                CodeAttempts = 5,
                CodeLockedUntil = BaseTime,
                CodeFails24h = 5,
                CodeFailsSince = BaseTime.AddHours(-24),
                CodeExpiresAt = BaseTime.AddMinutes(10),
                ExpiresAt = BaseTime.AddHours(23),
                Language = UiLanguage.Vi,
                RequestIp = IPAddress.Parse(TestIpGenerator.NextIpv4()),
                CreatedAt = BaseTime.AddMinutes(-5),
            });
            await db.SaveChangesAsync(Ct);
        }

        var claimedUntil = BaseTime.AddMinutes(2);
        var outbox = new OutboxEmail
        {
            Id = Guid.CreateVersion7(),
            Kind = EmailKind.SignupLink,
            ToEmail = email,
            Language = UiLanguage.Vi,
            Priority = EmailPolicy.Priority(EmailKind.SignupLink),
            Status = EmailStatus.Sending,
            Attempts = 1,
            ClaimedUntil = claimedUntil,
            ScheduledFor = BaseTime,
            ExpiresAt = BaseTime.AddHours(24),
            CreatedAt = BaseTime,
        };
        await using (var db = database.CreateContext())
        {
            db.EmailOutbox.Add(outbox);
            await db.SaveChangesAsync(Ct);
        }

        await using (var scope = host.Api.Services.CreateAsyncScope())
        {
            var factory = scope.ServiceProvider.GetRequiredService<SignupRequestFactory>();
            var queued = new QueuedEmail(outbox.Id, EmailKind.SignupLink, email, null, IPAddress.Parse(TestIpGenerator.NextIpv4()), null, UiLanguage.Vi, claimedUntil);
            await factory.CreateAsync(queued, isRealSignup: true, Ct);
        }

        await using (var db = database.CreateContext())
        {
            var newest = await db.SignupRequests.AsNoTracking()
                .Where(x => x.Email == email)
                .OrderByDescending(x => x.CreatedAt)
                .ThenByDescending(x => x.Id)
                .FirstAsync(Ct);
            Assert.Equal((short)0, newest.CodeAttempts);
            Assert.Null(newest.CodeLockedUntil);
            Assert.Equal((short)0, newest.CodeFails24h);
            Assert.Null(newest.CodeFailsSince);
        }

        await ExpireOutboxForEmailsAsync(email);
    }

    [Fact]
    public async Task Thieu_IP_tra_500_internal_error_va_khong_ghi_outbox()
    {
        var email = NewEmail();
        using var client = host.Api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);

        using var response = await client.PostAsJsonAsync(
            "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken }, Ct);

        await ProblemAssert.IsAsync(response, HttpStatusCode.InternalServerError, "internal_error");

        await using var db = database.CreateContext();
        Assert.False(await db.EmailOutbox.AsNoTracking().AnyAsync(x => x.ToEmail == email, Ct));
    }

    private Task<HttpResponseMessage> PostSignupAsync(string ip, string? email, string? turnstileToken, string? language = null)
    {
        var client = CreateBffClient(host.Api, ip);
        return client.PostAsJsonAsync("/api/auth/signup", new { email, turnstileToken, language }, Ct);
    }

    private static HttpClient CreateBffClient(WebApplicationFactory<Program> api, string ip)
    {
        var client = api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, ip);
        return client;
    }

    private async Task<User> AddUserAsync(string email)
    {
        var user = NewUser(email);
        await using var db = database.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private static User NewUser(string email) => new()
    {
        Email = email,
        EmailVerifiedAt = BaseTime,
        DisplayName = "Lộc",
        SecurityStamp = "stamp",
        CreatedAt = BaseTime,
        UpdatedAt = BaseTime,
    };

    private async Task SeedOutboxAsync(EmailKind kind, string email, IPAddress? ip, DateTimeOffset createdAt, int count)
    {
        await using var db = database.CreateContext();
        for (var i = 0; i < count; i++)
        {
            db.EmailOutbox.Add(new OutboxEmail
            {
                Kind = kind,
                ToEmail = email,
                Language = UiLanguage.Vi,
                RequestIp = ip,
                Priority = EmailPolicy.Priority(kind),
                // Đánh dấu Expired để DispatchDueAsync của test khác không gửi nhầm seed BR-24 và đốt hết hạn mức 70/ngày.
                Status = EmailStatus.Expired,
                ScheduledFor = createdAt,
                ExpiresAt = createdAt.AddHours(24),
                CreatedAt = createdAt,
            });
        }

        await db.SaveChangesAsync(Ct);
    }

    private async Task ExpireOutboxForEmailsAsync(params string[] emails)
    {
        if (emails.Length == 0)
        {
            return;
        }

        // Chuyển dòng Queued/Sending của test không gọi DispatchDueAsync sang Expired để test khác trong class không gửi nhầm.
        await using var db = database.CreateContext();
        await db.EmailOutbox
            .Where(x => emails.Contains(x.ToEmail) && (x.Status == EmailStatus.Queued || x.Status == EmailStatus.Sending))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
    }

    private static async Task SeedSentAsync(string connectionString, EmailKind kind, int count, DateTimeOffset sentAt)
    {
        await using var db = DatabaseFixture.CreateContext(connectionString);
        for (var i = 0; i < count; i++)
        {
            db.EmailOutbox.Add(new OutboxEmail
            {
                Kind = kind,
                ToEmail = $"seed-{i}@learnops.test",
                Language = UiLanguage.Vi,
                Priority = EmailPolicy.Priority(kind),
                Status = EmailStatus.Sent,
                ScheduledFor = sentAt,
                SentAt = sentAt,
                ExpiresAt = sentAt.AddHours(24),
                CreatedAt = sentAt,
            });
        }

        await db.SaveChangesAsync(Ct);
    }

    private static string WithoutTraceId(JsonElement body)
    {
        var obj = new Dictionary<string, JsonElement>();
        foreach (var prop in body.EnumerateObject())
        {
            if (prop.Name != "traceId")
            {
                obj[prop.Name] = prop.Value;
            }
        }

        return JsonSerializer.Serialize(obj);
    }

    [Fact]
    public async Task TC05c_Gui_lai_sau_loi_mo_ho_gui_dung_noi_dung_khoa_cu_va_chi_co_1_signup_requests()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var email = NewEmail();
            await using var sepHost = CreateCustomHost(sepConn);
            using var client = CreateBffClient(sepHost, TestIpGenerator.NextIpv4());

            using var signupResponse = await client.PostAsJsonAsync(
                "/api/auth/signup", new { email, turnstileToken = ValidTurnstileToken, language = "vi" }, Ct);
            Assert.Equal(HttpStatusCode.Accepted, signupResponse.StatusCode);

            using var stopping = new CancellationTokenSource();
            var attempts = new List<(EmailMessage Message, string Key)>();
            sepHost.Sender.OnSend = (message, key) =>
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
                var pending = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.ToEmail == email, Ct);
                outboxId = pending.Id;
                Assert.Equal((EmailStatus.Sending, 1), (pending.Status, pending.Attempts));
                Assert.NotNull(pending.ContentSealed);
                Assert.Equal(1, await db.SignupRequests.AsNoTracking().CountAsync(x => x.Email == email, Ct));
            }

            // Hết hạn nhận việc 2 phút (+ 1 giây), lần gửi lại dùng đúng nội dung đã mã hóa.
            sepHost.Clock.SetUtcNow(BaseTime.AddMinutes(2).AddSeconds(1));
            await dispatcher.DispatchDueAsync(Ct);

            Assert.Equal(2, attempts.Count);
            var first = attempts[0];
            var second = attempts[1];
            Assert.Equal($"outbox/{outboxId}", first.Key);
            Assert.Equal(first.Key, second.Key);
            Assert.Equal(first.Message.Subject, second.Message.Subject);
            Assert.Equal(first.Message.Text, second.Message.Text);
            Assert.Equal(first.Message.Html, second.Message.Html);

            var tokenMatch = SignupLinkRegex().Match(second.Message.Text);
            var codeMatch = SixDigitCodeRegex().Match(second.Message.Text);
            Assert.True(tokenMatch.Success, $"Không tìm thấy link đăng ký: {second.Message.Text}");
            Assert.True(codeMatch.Success, $"Không tìm thấy mã 6 số: {second.Message.Text}");
            var rawToken = tokenMatch.Groups[1].Value;
            var rawCode = codeMatch.Groups[1].Value;

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var done = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == outboxId, Ct);
                Assert.Equal((EmailStatus.Sent, 2), (done.Status, done.Attempts));
                Assert.Null(done.ContentSealed);

                var row = await db.SignupRequests.AsNoTracking().SingleAsync(x => x.Email == email, Ct);
                Assert.Equal(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken)), row.TokenHash);
                Assert.Equal(SignupCrypto.HashCode(sepHost.HmacKeyBytes, row.Id, rawCode), row.CodeHash);
            }

            AssertLogsDoNotContain(
                sepHost.Logs, email, rawToken, rawCode, second.Message.Subject, sepHost.HmacKey, sepHost.EmailContentKey);
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task TC05c_Ban_ma_hong_danh_dau_failed_content_unreadable_khong_gui_va_khong_tao_signup_requests()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var email = NewEmail();
            await using var sepHost = CreateCustomHost(sepConn);
            var sealer = new EmailContentSealer(Convert.FromBase64String(sepHost.EmailContentKey));
            var outboxId = Guid.CreateVersion7();
            var secretSubject = "TIEU-DE-BI-MAT-998877";
            var secretUrl = $"{PublicUrl}/signup/set-password?token=sg_secret_tampered";
            var tampered = sealer.Seal(outboxId, new EmailContent(secretSubject, ["Mã 998877"], secretUrl, "Đặt mật khẩu"));
            tampered[^1] ^= 0x01;

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                db.EmailOutbox.Add(new OutboxEmail
                {
                    Id = outboxId,
                    Kind = EmailKind.SignupLink,
                    ToEmail = email,
                    Language = UiLanguage.Vi,
                    Priority = EmailPolicy.Priority(EmailKind.SignupLink),
                    Status = EmailStatus.Queued,
                    ContentSealed = tampered,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddHours(24),
                    CreatedAt = BaseTime,
                });
                await db.SaveChangesAsync(Ct);
            }

            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            Assert.Empty(sepHost.Sender.Sent);
            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var row = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == outboxId, Ct);
                Assert.Equal(EmailStatus.Failed, row.Status);
                Assert.Equal(EmailDispatcher.ContentUnreadableError, row.LastError);
                Assert.Null(row.ContentSealed);
                Assert.False(await db.SignupRequests.AsNoTracking().AnyAsync(x => x.Email == email, Ct));
            }

            AssertLogsDoNotContain(sepHost.Logs, email, "998877", secretUrl, secretSubject, sepHost.EmailContentKey);
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    [Fact]
    public async Task Mat_quyen_giu_email_truoc_khi_composer_vao_transaction_khong_tao_signup_requests_khong_vo_hieu_ma_cu_va_khong_gui()
    {
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var email = NewEmail();
            var outboxId = Guid.CreateVersion7();
            var oldRequestId = Guid.CreateVersion7();
            var oldCodeExpiresAt = BaseTime.AddMinutes(10);
            var newClaim = BaseTime.AddMinutes(10);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                db.SignupRequests.Add(new SignupRequest
                {
                    Id = oldRequestId,
                    Email = email,
                    TokenHash = SignupCrypto.HashRandomToken(),
                    CodeHash = SignupCrypto.HashRandomCode(Convert.FromBase64String(ApiFactory.GenerateTestCodeHmacKey())),
                    CodeExpiresAt = oldCodeExpiresAt,
                    ExpiresAt = BaseTime.AddHours(23),
                    Language = UiLanguage.Vi,
                    RequestIp = IPAddress.Parse(TestIpGenerator.NextIpv4()),
                    CreatedAt = BaseTime.AddMinutes(-5),
                });
                db.EmailOutbox.Add(new OutboxEmail
                {
                    Id = outboxId,
                    Kind = EmailKind.SignupLink,
                    ToEmail = email,
                    Language = UiLanguage.Vi,
                    Priority = EmailPolicy.Priority(EmailKind.SignupLink),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddHours(24),
                    CreatedAt = BaseTime,
                });
                await db.SaveChangesAsync(Ct);
            }

            var stealer = new StealClaimOnComposerTransactionInterceptor(sepConn, outboxId, newClaim);
            await using var sepHost = CreateCustomHost(
                sepConn,
                configureDb: options => options.AddInterceptors(stealer));

            var dispatcher = sepHost.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            Assert.True(stealer.StoleClaim, "Interceptor phải đổi claimed_until trước khi composer kiểm giữ việc.");
            Assert.Empty(sepHost.Sender.Sent);

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var rows = await db.SignupRequests.AsNoTracking().Where(x => x.Email == email).ToListAsync(Ct);
                var onlyRow = Assert.Single(rows);
                Assert.Equal(oldRequestId, onlyRow.Id);
                Assert.Equal(oldCodeExpiresAt, onlyRow.CodeExpiresAt);

                var outbox = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == outboxId, Ct);
                Assert.Equal((EmailStatus.Sending, 2, newClaim), (outbox.Status, outbox.Attempts, outbox.ClaimedUntil));
                Assert.Null(outbox.ContentSealed);
                Assert.Null(outbox.LastError);
            }

            Assert.Contains(
                sepHost.Logs.Lines,
                line => line.Contains("Mất quyền giữ email", StringComparison.Ordinal) && line.Contains(outboxId.ToString(), StringComparison.Ordinal));
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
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
            // Giao dịch 1 là ClaimNextAsync; giao dịch 2 là SignupRequestFactory.CreateAsync.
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

    private void AssertLogsDoNotContain(params string[] secrets) => AssertLogsDoNotContain(host.Logs, secrets);

    private static void AssertLogsDoNotContain(LogCollector logs, params string[] secrets) =>
        LogCollector.AssertDoesNotContain(logs.Lines, StringComparison.Ordinal, secrets);

    private CustomHostFactory CreateCustomHost(
        string connectionString,
        int? maxAccounts = null,
        Action<DbContextOptionsBuilder>? configureDb = null)
    {
        var turnstile = new LoginTests.SwitchableTurnstileHandler();
        turnstile.SetPassAll();
        var clock = new FakeTimeProvider(BaseTime);
        var logs = new LogCollector();
        var sender = new RecordingEmailSender();
        var hmacKey = ApiFactory.GenerateTestCodeHmacKey();
        var emailContentKey = ApiFactory.GenerateTestEmailContentKey();
        var maxAccountsValue = maxAccounts?.ToString(CultureInfo.InvariantCulture) ?? ApiFactory.SharedDbMaxAccounts;

        return new CustomHostFactory(connectionString, maxAccountsValue, hmacKey, emailContentKey, turnstile, clock, logs, sender, configureDb);
    }

    private sealed class CustomHostFactory(
        string connectionString,
        string maxAccounts,
        string hmacKey,
        string emailContentKey,
        LoginTests.SwitchableTurnstileHandler turnstile,
        FakeTimeProvider clock,
        LogCollector logs,
        RecordingEmailSender sender,
        Action<DbContextOptionsBuilder>? configureDb) : WebApplicationFactory<Program>
    {
        public FakeTimeProvider Clock => clock;

        public LogCollector Logs => logs;

        public RecordingEmailSender Sender => sender;

        public string HmacKey => hmacKey;

        public byte[] HmacKeyBytes => Convert.FromBase64String(hmacKey);

        public string EmailContentKey => emailContentKey;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
            builder.UseSetting(SignupOptions.CodeHmacKeyName, hmacKey);
            builder.UseSetting(SignupOptions.PublicUrlName, PublicUrl);
            builder.UseSetting(SignupOptions.MaxAccountsName, maxAccounts);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", connectionString);
            builder.UseSetting("EMAIL_PROVIDER", "smtp");
            builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
            builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
            builder.UseSetting("EMAIL_CONTENT_KEY", emailContentKey);
            builder.UseSetting("SMTP_HOST", "127.0.0.1");
            builder.UseSetting("SMTP_PORT", "1");
            builder.UseSetting("SMTP_SECURITY", "none");
            builder.ConfigureLogging(logging => logging.AddProvider(logs));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
                services.RemoveAll<IEmailSender>();
                services.AddSingleton<IEmailSender>(sender);
                services.Remove(services.Single(service => service.ImplementationType == typeof(EmailWorker)));
                if (configureDb is not null)
                {
                    services.ConfigureDbContext<LearnOpsDbContext>(configureDb);
                }
            });
            builder.ConfigureTestServices(services =>
            {
                services.AddHttpClient<ITurnstileVerifier, LearnOps.Api.Modules.Platform.Turnstile.TurnstileVerifier>()
                    .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(turnstile));
            });
        }
    }

    public sealed class SignupApiHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public LogCollector Logs { get; } = new();

        public LoginTests.SwitchableTurnstileHandler Turnstile { get; } = new();

        public RecordingEmailSender Sender { get; } = new();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public byte[] HmacKeyBytes => Convert.FromBase64String(HmacKey);

        /// <summary>
        /// DB riêng của class: worker gửi email của class khác không lấy mất email của class này,
        /// và hạn mức email (BR-29) không cộng dồn với test khác.
        /// </summary>
        public SignupDatabase Db { get; private set; } = null!;

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public async ValueTask InitializeAsync()
        {
            Db = new SignupDatabase(database, await database.CreateSeparateDatabaseAsync());
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
                builder.UseSetting(SignupOptions.CodeHmacKeyName, HmacKey);
                builder.UseSetting(SignupOptions.PublicUrlName, PublicUrl);
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", Db.ApiConnectionString);
                // DB riêng của class vẫn tích lũy users giữa các test; test BR-37 dùng DB riêng với trần riêng.
                builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
                builder.UseSetting("EMAIL_PROVIDER", "smtp");
                builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
                builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
                builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
                builder.UseSetting("SMTP_HOST", "127.0.0.1");
                builder.UseSetting("SMTP_PORT", "1");
                builder.UseSetting("SMTP_SECURITY", "none");
                builder.ConfigureLogging(logging => logging.AddProvider(Logs));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(Clock);
                    services.RemoveAll<IEmailSender>();
                    services.AddSingleton<IEmailSender>(Sender);
                    services.Remove(services.Single(service => service.ImplementationType == typeof(EmailWorker)));
                });
                builder.ConfigureTestServices(services =>
                {
                    services.AddHttpClient<ITurnstileVerifier, LearnOps.Api.Modules.Platform.Turnstile.TurnstileVerifier>()
                        .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(Turnstile));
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

    public sealed class RecordingEmailSender : IEmailSender
    {
        public List<(EmailMessage Message, string Key)> Sent { get; } = [];

        public Action<EmailMessage, string>? OnSend { get; set; }

        public Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
        {
            OnSend?.Invoke(message, idempotencyKey);
            Sent.Add((message, idempotencyKey));
            return Task.CompletedTask;
        }
    }

    /// <summary>
    /// Khi request 1 chạy câu COUNT(*) trên email_outbox (theo to_email), giữ nó lại cho tới khi:
    /// - request 2 cũng lọt vào COUNT(*) (không có khóa -> cả 2 cùng thấy 2 -> tổng 4 -> đỏ), HOẶC
    /// - pg_locks xác nhận request 2 đang chờ advisory lock (có khóa -> thả request 1 -> tổng 3 -> xanh).
    /// </summary>
    private sealed class Br24RaceInterceptor(string connectionString, long lockKey) : DbCommandInterceptor
    {
        private int _entered;
        private readonly TaskCompletionSource _secondEntered = new(TaskCreationOptions.RunContinuationsAsynchronously);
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
                    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                    while (!_secondEntered.Task.IsCompleted && !deadline.IsCancellationRequested)
                    {
                        if (await HasWaitingAdvisoryLockAsync(deadline.Token))
                        {
                            ObservedLockWait = true;
                            break;
                        }

                        await Task.Yield();
                    }
                }
                else if (order == 2)
                {
                    _secondEntered.TrySetResult();
                }
            }

            return result;
        }

        private async Task<bool> HasWaitingAdvisoryLockAsync(CancellationToken cancellationToken)
        {
            await using var conn = new NpgsqlConnection(connectionString);
            await conn.OpenAsync(cancellationToken);
            await using var cmd = new NpgsqlCommand(
                "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND classid::int = @c AND objid::int = @o AND NOT granted)",
                conn);
            cmd.Parameters.AddWithValue("c", _classId);
            cmd.Parameters.AddWithValue("o", _objId);
            return (bool)(await cmd.ExecuteScalarAsync(cancellationToken))!;
        }

        private static bool IsEmailOutboxCountByEmail(string sql) =>
            sql.Contains("count(*)", StringComparison.OrdinalIgnoreCase)
            && sql.Contains("email_outbox", StringComparison.OrdinalIgnoreCase)
            && sql.Contains("to_email", StringComparison.OrdinalIgnoreCase);
    }

    private sealed class FailOnceOnSaveInterceptor(string targetEmail) : SaveChangesInterceptor
    {
        public bool FailedOnce { get; private set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (!FailedOnce
                && eventData.Context is not null
                && eventData.Context.ChangeTracker.Entries<SignupRequest>()
                    .Any(e => e.State == EntityState.Added && e.Entity.Email == targetEmail))
            {
                FailedOnce = true;
                throw new InvalidOperationException("Simulated SaveChanges failure");
            }

            return ValueTask.FromResult(result);
        }
    }

    private sealed class SignupRequestRaceInterceptor(string connectionString, long lockKey) : DbCommandInterceptor
    {
        private int _entered;
        private readonly TaskCompletionSource _secondEntered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly int _classId = unchecked((int)(lockKey >> 32));
        private readonly int _objId = unchecked((int)(lockKey & 0xFFFF_FFFF));

        public bool ObservedLockWait { get; private set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("signup_requests", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("SELECT", StringComparison.OrdinalIgnoreCase))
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

    private sealed class NonDisposingHandler(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        protected override void Dispose(bool disposing)
        {
            // Không dispose inner handler dùng chung khi IHttpClientFactory xoay vòng handler.
        }
    }

    private static string NewEmail() => $"su-{Guid.NewGuid():N}@learnops.test";

    [GeneratedRegex(@"https://learnops\.test/signup/set-password\?token=(sg_[A-Za-z0-9_-]+)")]
    private static partial Regex SignupLinkRegex();

    // Token trong link có thể chứa "-123456-", nên không dùng \b (coi "-" là ranh giới từ).
    [GeneratedRegex(@"(?<![\w-])(\d{6})(?![\w-])")]
    private static partial Regex SixDigitCodeRegex();

    [GeneratedRegex(@"<[^>]+>")]
    private static partial Regex HtmlTagRegex();
}
