using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.AspNetCore.Authentication;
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

namespace LearnOps.Api.Tests;

// FR-01, BR-01, BR-02, BR-40, BR-46, BR-47, NFR-02, NFR-07, ADR-0004, STRIDE I2.
// TC-03a/b/c, TC-102, TC-107, TC-110, TC-132, TC-133 d/e/f/g, TC-160.
public sealed class LoginTests : IClassFixture<LoginTests.LoginApiHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);
    private const string ValidPassword = "MatKhauAnToan!123";
    private const string WrongPassword = "SaiMatKhau!999";
    private const string ValidTurnstileToken = "turnstile-token-ok";

    private readonly DatabaseFixture database;
    private readonly LoginApiHost host;

    public LoginTests(DatabaseFixture database, LoginApiHost host)
    {
        this.database = database;
        this.host = host;
        // Đặt lại trạng thái dùng chung trước mỗi test để không phụ thuộc thứ tự chạy.
        host.Clock.SetUtcNow(BaseTime);
        host.Turnstile.SetPassAll();
        host.Hasher.Reset();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Dang_nhap_tra_dung_displayName_trong_user()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword, UiLanguage.Vi, UiTheme.System, "Nguyễn Văn Lộc");

        using var response = await PostLoginAsync(ip, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var userJson = body.GetProperty("user");
        var names = userJson.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal).ToArray();
        Assert.Equal(["displayName", "email", "id", "uiLanguage", "uiTheme"], names);
        Assert.Equal("Nguyễn Văn Lộc", userJson.GetProperty("displayName").GetString());
    }

    [Fact]
    public async Task Dang_nhap_dung_tra_200_du_truong_luu_session_va_goi_duoc_whoami()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var user = await AddUserWithPasswordAsync(email, ValidPassword, UiLanguage.En, UiTheme.Dark);
        const string ua = "LearnOpsTestBrowser/1.0";

        using var response = await PostLoginAsync(ip, email, ValidPassword, userAgent: ua);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var sessionId = body.GetProperty("sessionId").GetGuid();
        var accessToken = body.GetProperty("accessToken").GetString()!;
        var refreshToken = body.GetProperty("refreshToken").GetString()!;
        Assert.StartsWith("rt_", refreshToken, StringComparison.Ordinal);
        Assert.Equal(BaseTime.AddMinutes(5), body.GetProperty("accessTokenExpiresAt").GetDateTimeOffset());
        Assert.Equal(BaseTime.AddDays(7), body.GetProperty("refreshTokenExpiresAt").GetDateTimeOffset());

        var userJson = body.GetProperty("user");
        Assert.Equal(user.Id, userJson.GetProperty("id").GetGuid());
        Assert.Equal(email, userJson.GetProperty("email").GetString());
        Assert.Equal("en", userJson.GetProperty("uiLanguage").GetString());
        Assert.Equal("dark", userJson.GetProperty("uiTheme").GetString());

        await using (var db = database.CreateContext())
        {
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
            Assert.Equal(user.Id, session.UserId);
            Assert.Equal(IPAddress.Parse(ip), session.Ip);
            Assert.Equal(ua, session.UserAgent);
        }

        using var client = host.Api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, ip);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var whoami = await client.GetAsync("/test/whoami", Ct);
        Assert.Equal(HttpStatusCode.OK, whoami.StatusCode);
        var whoamiJson = await whoami.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(user.Id.ToString(), whoamiJson.GetProperty("userId").GetString());

        AssertLogsDoNotContain(email, ValidPassword, accessToken, refreshToken, ip, ApiFactory.TestTurnstileSecret);
    }

    [Fact]
    public async Task Dang_nhap_thanh_cong_bang_IPv6_day_du_luu_dung_sessions_ip()
    {
        var email = NewEmail();
        var ipv6 = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}::42";
        await AddUserWithPasswordAsync(email, ValidPassword);

        using var response = await PostLoginAsync(ipv6, email, ValidPassword);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var sessionId = body.GetProperty("sessionId").GetGuid();

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
        Assert.Equal(IPAddress.Parse(ipv6), session.Ip);

        AssertLogsDoNotContain(email, ValidPassword, ipv6, ApiFactory.TestTurnstileSecret);
    }

    [Fact]
    public async Task Dang_nhap_bang_IPv6_co_scope_id_bo_scope_va_luu_sessions_ip_khong_loi()
    {
        var email = NewEmail();
        var ipv6 = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}::42";
        await AddUserWithPasswordAsync(email, ValidPassword);

        using var response = await PostLoginAsync($"{ipv6}%1", email, ValidPassword);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var sessionId = body.GetProperty("sessionId").GetGuid();

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);
        Assert.Equal(IPAddress.Parse(ipv6), session.Ip);
    }

    [Fact]
    public async Task UserAgent_null_va_dai_hon_400_ky_tu_duoc_luu_dung()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);

        using var rNull = await PostLoginAsync(ip, email, ValidPassword, userAgent: null);
        Assert.Equal(HttpStatusCode.OK, rNull.StatusCode);
        var sessionNullId = (await rNull.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

        var longUa = new string('U', 500);
        using var rLong = await PostLoginAsync(ip, email, ValidPassword, userAgent: longUa);
        Assert.Equal(HttpStatusCode.OK, rLong.StatusCode);
        var sessionLongId = (await rLong.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

        await using var db = database.CreateContext();
        var sNull = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionNullId, Ct);
        var sLong = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionLongId, Ct);
        Assert.Null(sNull.UserAgent);
        Assert.Equal(400, sLong.UserAgent!.Length);
        Assert.Equal(longUa[..400], sLong.UserAgent);
    }

    [Fact]
    public async Task UserAgent_chua_ky_tu_null_duoc_loc_va_khong_loi_500()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);

        using var rMixed = await PostLoginAsync(ip, email, ValidPassword, userAgent: "Mozilla/5.0\0Test");
        Assert.Equal(HttpStatusCode.OK, rMixed.StatusCode);
        var mixedSessionId = (await rMixed.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

        using var rOnlyNull = await PostLoginAsync(ip, email, ValidPassword, userAgent: "\0\0");
        Assert.Equal(HttpStatusCode.OK, rOnlyNull.StatusCode);
        var onlyNullSessionId = (await rOnlyNull.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("sessionId").GetGuid();

        await using var db = database.CreateContext();
        var sMixed = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == mixedSessionId, Ct);
        var sOnlyNull = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == onlyNullSessionId, Ct);
        Assert.Equal("Mozilla/5.0Test", sMixed.UserAgent);
        Assert.Null(sOnlyNull.UserAgent);
    }

    [Fact]
    public async Task Loi_khi_tao_phien_khong_xoa_bo_dem_khoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var user = await AddUserWithPasswordAsync(email, ValidPassword);

        for (var i = 1; i <= 2; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        host.SessionInsertFault.FailForUser(user.Id);
        try
        {
            using var response = await PostLoginAsync(ip, email, ValidPassword);
            await ProblemAssert.IsAsync(response, HttpStatusCode.InternalServerError, "internal_error");
        }
        finally
        {
            host.SessionInsertFault.Reset();
        }

        await using var db = database.CreateContext();
        var lockout = await db.LoginLockouts.AsNoTracking().SingleOrDefaultAsync(x => x.Email == email, Ct);
        Assert.NotNull(lockout);
        Assert.Equal(2, lockout.FailedCount);
        Assert.False(await db.Sessions.AsNoTracking().AnyAsync(s => s.UserId == user.Id, Ct));
    }

    [Fact]
    public async Task Email_254_ky_tu_hop_le_con_255_ky_tu_tra_400()
    {
        var ip = TestIpGenerator.NextIpv4();
        var domain193 = $"{new string('b', 60)}.{new string('c', 60)}.{new string('d', 60)}.learnops.t";
        var email254 = $"{new string('a', 60)}@{domain193}";
        var email255 = $"{new string('a', 61)}@{domain193}";
        Assert.Equal(254, email254.Length);
        Assert.Equal(255, email255.Length);

        await AddUserWithPasswordAsync(email254, ValidPassword);

        using var tooLong = await PostLoginAsync(ip, email255, ValidPassword);
        var body = await ProblemAssert.IsAsync(tooLong, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty("email", out _));

        using var ok = await PostLoginAsync(ip, email254, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
    }

    [Fact]
    public async Task BR02_Email_khac_hoa_thuong_va_co_khoang_trang_van_dang_nhap_duoc()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email.ToLowerInvariant(), ValidPassword);

        using var response = await PostLoginAsync(ip, $"  {email.ToUpperInvariant()}  ", ValidPassword);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("", ValidPassword, "email")]
    [InlineData("   ", ValidPassword, "email")]
    [InlineData("khong-phai-email", ValidPassword, "email")]
    [InlineData("a@b", ValidPassword, "email")]
    [InlineData("valid@learnops.test", "", "password")]
    public async Task Du_lieu_sai_dang_tra_400_validation_failed_va_khong_tang_bo_dem(string email, string password, string expectedField)
    {
        host.Clock.SetUtcNow(BaseTime);
        var ip = TestIpGenerator.NextIpv4();

        using var response = await PostLoginAsync(ip, email, password);

        var body = await ProblemAssert.IsAsync(response, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty(expectedField, out _), $"Thiếu lỗi cho trường {expectedField}");

        await using var db = database.CreateContext();
        var ipText = ClientIp.ToLimitKey(IPAddress.Parse(ip)).ToString();
        Assert.False(await db.LoginLockouts.AsNoTracking().AnyAsync(x => x.Ip == ipText, Ct));
    }

    [Fact]
    public async Task Mat_khau_129_ky_tu_tra_400_con_128_ky_tu_dung_tra_200()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var password128 = new string('A', 128);
        var password129 = new string('A', 129);
        await AddUserWithPasswordAsync(email, password128);

        using var tooLong = await PostLoginAsync(ip, email, password129);
        var body = await ProblemAssert.IsAsync(tooLong, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty("password", out _));
        Assert.Null(await GetLockoutAsync(email, ip));

        using var ok = await PostLoginAsync(ip, email, password128);
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
    }

    [Fact]
    public async Task Sai_mat_khau_1_va_2_lan_tra_401_khong_co_turnstileRequired()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);

        for (var i = 1; i <= 2; i++)
        {
            using var response = await PostLoginAsync(ip, email, WrongPassword);
            var body = await ProblemAssert.IsAsync(response, HttpStatusCode.Unauthorized, "invalid_credentials");
            Assert.False(HasTurnstileRequiredTrue(body));
            AssertLogsDoNotContain(email, WrongPassword, ip, ApiFactory.TestTurnstileSecret);
        }
    }

    [Fact]
    public async Task TC133e_Sai_lan_3_can_Turnstile_va_lan_4_khong_token_tra_403_khong_tang_dem()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 2; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        using var third = await PostLoginAsync(ip, email, WrongPassword);
        var thirdBody = await ProblemAssert.IsAsync(third, HttpStatusCode.Unauthorized, "invalid_credentials");
        Assert.True(thirdBody.GetProperty("turnstileRequired").GetBoolean());

        using var fourth = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: null);
        await ProblemAssert.IsAsync(fourth, HttpStatusCode.Forbidden, "turnstile_required");

        var lockout = await GetLockoutAsync(email, ip);
        Assert.NotNull(lockout);
        Assert.Equal(3, lockout.FailedCount);
        Assert.Null(lockout.LockedUntil);
    }

    [Fact]
    public async Task TC133e_Sau_3_lan_sai_gui_token_sai_khong_rong_tra_403_khong_tang_dem()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        await FailThreeTimesAsync(email, ip);
        host.Turnstile.SetAcceptOnly(ValidTurnstileToken);

        using var fourth = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: "bad-token");
        await ProblemAssert.IsAsync(fourth, HttpStatusCode.Forbidden, "turnstile_required");

        var lockout = await GetLockoutAsync(email, ip);
        Assert.NotNull(lockout);
        Assert.Equal(3, lockout.FailedCount);
        Assert.Null(lockout.LockedUntil);
    }

    [Fact]
    public async Task TC133f_Sau_lan_sai_3_co_token_hop_le_va_mat_khau_dung_tra_200_va_xoa_dong_khoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        await FailThreeTimesAsync(email, ip);
        host.Turnstile.SetAcceptOnly(ValidTurnstileToken);

        using var response = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: ValidTurnstileToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Null(await GetLockoutAsync(email, ip));
        AssertLogsDoNotContain(email, ValidPassword, ValidTurnstileToken, ip, ApiFactory.TestTurnstileSecret);
    }

    [Fact]
    public async Task TC133g_Sau_lan_sai_3_co_token_hop_le_nhung_sai_mat_khau_tra_401_va_dem_4()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        await FailThreeTimesAsync(email, ip);
        host.Turnstile.SetAcceptOnly(ValidTurnstileToken);

        using var response = await PostLoginAsync(ip, email, WrongPassword, turnstileToken: ValidTurnstileToken);

        var body = await ProblemAssert.IsAsync(response, HttpStatusCode.Unauthorized, "invalid_credentials");
        Assert.True(body.GetProperty("turnstileRequired").GetBoolean());
        var lockout = await GetLockoutAsync(email, ip);
        Assert.NotNull(lockout);
        Assert.Equal(4, lockout.FailedCount);
    }

    [Fact]
    public async Task TC133d_Turnstile_Unavailable_van_cho_qua_va_ghi_log_canh_bao()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var traceId = NewTraceId();
        await AddUserWithPasswordAsync(email, ValidPassword);
        await FailThreeTimesAsync(email, ip);
        host.Turnstile.SetHttpStatus(HttpStatusCode.InternalServerError);
        try
        {
            using var response = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: "some-turnstile-token", traceId: traceId);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var traceLogs = host.Logs.Lines.Where(line => line.Contains(traceId, StringComparison.Ordinal)).ToArray();
            Assert.Contains(traceLogs, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase)
                && line.Contains("Turnstile", StringComparison.Ordinal));
            AssertLogsDoNotContain("some-turnstile-token", ValidPassword, email, ip, ApiFactory.TestTurnstileSecret);
        }
        finally
        {
            host.Turnstile.SetPassAll();
        }
    }

    [Fact]
    public async Task TC03a_b_c_Sai_5_lan_khoa_15_phut_IP_khac_vao_duoc_va_het_15_phut_mo_khoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ip1, email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // TC-03a: lần 6 mật khẩu đúng vẫn 423 và retryAfterSeconds đúng 900 giây.
        using var locked = await PostLoginAsync(ip1, email, ValidPassword, turnstileToken: ValidTurnstileToken);
        var lockedBody = await ProblemAssert.IsAsync(locked, HttpStatusCode.Locked, "locked");
        Assert.Equal(900, lockedBody.GetProperty("retryAfterSeconds").GetInt32());

        // Mốc 14 phút 59 giây vẫn phải bị khóa 423.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(14).AddSeconds(59));
        using var stillLocked = await PostLoginAsync(ip1, email, ValidPassword, turnstileToken: ValidTurnstileToken);
        await ProblemAssert.IsAsync(stillLocked, HttpStatusCode.Locked, "locked");

        // TC-03b: IP khác vẫn 200.
        using var otherIp = await PostLoginAsync(ip2, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, otherIp.StatusCode);

        // TC-03c: quá 15 phút, IP 1 mật khẩu đúng -> 200 và xóa dòng khóa.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(15).AddSeconds(1));
        using var unlocked = await PostLoginAsync(ip1, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, unlocked.StatusCode);
        Assert.Null(await GetLockoutAsync(email, ip1));
    }

    // Stryker tìm ra: đổi "lockedUntil > now" thành ">=" mà không test nào đỏ. Đúng giây hết khóa phải mở.
    [Fact]
    public async Task Dung_giay_het_khoa_15_phut_thi_mo_khoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(15));
        using var atExpiry = await PostLoginAsync(ip, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, atExpiry.StatusCode);
    }

    [Fact]
    public async Task Sau_khi_het_khoa_15_phut_sai_lai_1_lan_thi_dem_tu_1()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(15).AddSeconds(1));
        using var afterExpiry = await PostLoginAsync(ip, email, WrongPassword);
        var body = await ProblemAssert.IsAsync(afterExpiry, HttpStatusCode.Unauthorized, "invalid_credentials");
        Assert.False(HasTurnstileRequiredTrue(body));

        var lockout = await GetLockoutAsync(email, ip);
        Assert.NotNull(lockout);
        Assert.Equal(1, lockout.FailedCount);
        Assert.Null(lockout.LockedUntil);
    }

    [Fact]
    public async Task TC132_Email_co_va_khong_co_tai_khoan_phan_hoi_giong_het_nhau_qua_6_lan_sai()
    {
        host.Clock.SetUtcNow(BaseTime);
        var existingEmail = NewEmail();
        var missingEmail = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(existingEmail, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 6; i++)
        {
            var token = i >= 4 ? ValidTurnstileToken : null;
            using var r1 = await PostLoginAsync(ip, existingEmail, WrongPassword, turnstileToken: token);
            using var r2 = await PostLoginAsync(ip, missingEmail, WrongPassword, turnstileToken: token);

            Assert.Equal(r1.StatusCode, r2.StatusCode);
            Assert.Equal(i == 6 ? HttpStatusCode.Locked : HttpStatusCode.Unauthorized, r1.StatusCode);

            using var doc1 = JsonDocument.Parse(await r1.Content.ReadAsStringAsync(Ct));
            using var doc2 = JsonDocument.Parse(await r2.Content.ReadAsStringAsync(Ct));
            var e1 = doc1.RootElement;
            var e2 = doc2.RootElement;

            var keys1 = e1.EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
            var keys2 = e2.EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
            Assert.Equal(keys1, keys2);
            Assert.Equal(e1.GetProperty("code").GetString(), e2.GetProperty("code").GetString());
            Assert.Equal(e1.GetProperty("title").GetString(), e2.GetProperty("title").GetString());
            Assert.Equal(e1.GetProperty("detail").GetString(), e2.GetProperty("detail").GetString());

            if (e1.TryGetProperty("turnstileRequired", out var t1))
            {
                Assert.Equal(t1.GetBoolean(), e2.GetProperty("turnstileRequired").GetBoolean());
            }

            if (e1.TryGetProperty("retryAfterSeconds", out var w1))
            {
                var diff = Math.Abs(w1.GetInt32() - e2.GetProperty("retryAfterSeconds").GetInt32());
                Assert.InRange(diff, 0, 1);
            }
        }
    }

    [Fact]
    public async Task TC160_Email_khong_ton_tai_va_tai_khoan_khong_co_mat_khau_van_goi_hasher_1_lan()
    {
        host.Clock.SetUtcNow(BaseTime);
        var missingEmail = NewEmail();
        var oauthOnlyEmail = NewEmail();
        var ip = TestIpGenerator.NextIpv4();

        var now = host.Clock.GetUtcNow();
        await using (var db = database.CreateContext())
        {
            db.Users.Add(new User
            {
                Email = oauthOnlyEmail,
                EmailVerifiedAt = now,
                DisplayName = "Lộc",
                PasswordHash = null,
                SecurityStamp = "stamp",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync(Ct);
        }

        host.Hasher.Reset();
        using var r1 = await PostLoginAsync(ip, missingEmail, WrongPassword);
        await ProblemAssert.IsAsync(r1, HttpStatusCode.Unauthorized, "invalid_credentials");
        Assert.Equal(1, host.Hasher.VerifyCalls);

        host.Hasher.Reset();
        using var r2 = await PostLoginAsync(ip, oauthOnlyEmail, WrongPassword);
        await ProblemAssert.IsAsync(r2, HttpStatusCode.Unauthorized, "invalid_credentials");
        Assert.Equal(1, host.Hasher.VerifyCalls);
    }

    [Fact]
    public async Task TC110_Khoa_IPv6_gop_theo_dai_64()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var prefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        var otherPrefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync($"{prefix}::10", email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        using var sameSubnet = await PostLoginAsync($"{prefix}::99", email, ValidPassword, turnstileToken: ValidTurnstileToken);
        await ProblemAssert.IsAsync(sameSubnet, HttpStatusCode.Locked, "locked");

        using var differentSubnet = await PostLoginAsync($"{otherPrefix}::10", email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, differentSubnet.StatusCode);

        var lockout = await GetLockoutAsync(email, $"{prefix}::10");
        Assert.NotNull(lockout);
        Assert.Equal($"{prefix}::", lockout.Ip);
    }

    [Fact]
    public async Task TC102_Gui_kem_X_Forwarded_For_gia_van_bi_khoa()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        using var spoofed = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: ValidTurnstileToken, xForwardedFor: "9.9.9.9");
        await ProblemAssert.IsAsync(spoofed, HttpStatusCode.Locked, "locked");
    }

    [Fact]
    public async Task TC107_Qua_20_lan_moi_phut_tu_mot_IP_tra_429_va_IPv6_cung_64_cung_bi_429()
    {
        host.Clock.SetUtcNow(BaseTime);
        var ip = TestIpGenerator.NextIpv4();
        var otherIp = TestIpGenerator.NextIpv4();
        var otherEmail = NewEmail();
        await AddUserWithPasswordAsync(otherEmail, ValidPassword);

        for (var i = 1; i <= 20; i++)
        {
            using var fail = await PostLoginAsync(ip, NewEmail(), WrongPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        using var blocked = await PostLoginAsync(ip, NewEmail(), WrongPassword);
        var blockedBody = await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.NotNull(blocked.Headers.RetryAfter);
        Assert.InRange(blockedBody.GetProperty("retryAfterSeconds").GetInt32(), 1, 60);

        using var otherAllowed = await PostLoginAsync(otherIp, otherEmail, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, otherAllowed.StatusCode);

        // Kiểm gộp /64 cho IPv6.
        var ipv6Prefix = $"2001:db8:{Random.Shared.Next(1, 60000):x}:{Random.Shared.Next(1, 60000):x}";
        for (var i = 1; i <= 20; i++)
        {
            using var fail = await PostLoginAsync($"{ipv6Prefix}::1", NewEmail(), WrongPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        using var blockedSameSubnet = await PostLoginAsync($"{ipv6Prefix}::ffff", NewEmail(), WrongPassword);
        await ProblemAssert.IsAsync(blockedSameSubnet, HttpStatusCode.TooManyRequests, "rate_limited");
    }

    [Fact]
    public async Task TC107_Request_400_cung_bi_dem_vao_gioi_han_20_lan_phut()
    {
        var ip = TestIpGenerator.NextIpv4();
        for (var i = 1; i <= 20; i++)
        {
            using var bad = await PostLoginAsync(ip, "khong-phai-email", ValidPassword);
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        }

        using var blocked = await PostLoginAsync(ip, "khong-phai-email", ValidPassword);
        await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
    }

    [Fact]
    public async Task IPv4_va_IPv4_mapped_IPv6_dung_chung_khoa_va_rate_limit()
    {
        var email = NewEmail();
        var ipv4 = TestIpGenerator.NextIpv4();
        var mapped = $"::ffff:{ipv4}";
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        // 5 lần sai qua IPv4 -> khóa cả ::ffff:IPv4.
        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ipv4, email, WrongPassword, turnstileToken: i >= 4 ? ValidTurnstileToken : null);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        using var lockedMapped = await PostLoginAsync(mapped, email, ValidPassword, turnstileToken: ValidTurnstileToken);
        await ProblemAssert.IsAsync(lockedMapped, HttpStatusCode.Locked, "locked");

        // Đếm rate limit chung bucket: 10 lần qua IPv4 + 10 lần qua ::ffff:IPv4 = đủ 20 lần/phút.
        var rateIpv4 = TestIpGenerator.NextIpv4();
        var rateMapped = $"::ffff:{rateIpv4}";
        for (var i = 1; i <= 10; i++)
        {
            using var r1 = await PostLoginAsync(rateIpv4, "khong-phai-email", ValidPassword);
            Assert.Equal(HttpStatusCode.BadRequest, r1.StatusCode);
        }

        for (var i = 1; i <= 10; i++)
        {
            using var r2 = await PostLoginAsync(rateMapped, "khong-phai-email", ValidPassword);
            Assert.Equal(HttpStatusCode.BadRequest, r2.StatusCode);
        }

        using var blocked = await PostLoginAsync(rateMapped, "khong-phai-email", ValidPassword);
        await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
    }

    [Fact]
    public async Task Accept_Language_en_tra_tieng_Anh_cho_400_va_3_ma_loi_moi()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetAcceptOnly(ValidTurnstileToken);

        // 400 validation_failed
        using var bad = await PostLoginAsync(ip, "khong-phai-email", ValidPassword, acceptLanguage: "en");
        var badBody = await ProblemAssert.IsAsync(bad, HttpStatusCode.BadRequest, "validation_failed");
        Assert.Equal("Invalid data", badBody.GetProperty("title").GetString());
        Assert.Equal("Email format is invalid.", badBody.GetProperty("errors").GetProperty("email")[0].GetString());

        // 401 invalid_credentials (3 lần sai)
        for (var i = 1; i <= 3; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword, acceptLanguage: "en");
            var failBody = await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
            Assert.Equal("Incorrect email or password", failBody.GetProperty("title").GetString());
        }

        // 403 turnstile_required
        using var needCaptcha = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: null, acceptLanguage: "en");
        var captchaBody = await ProblemAssert.IsAsync(needCaptcha, HttpStatusCode.Forbidden, "turnstile_required");
        Assert.Equal("Human verification required", captchaBody.GetProperty("title").GetString());

        // Sai thêm 2 lần -> đủ 5 lần khóa.
        for (var i = 4; i <= 5; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword, turnstileToken: ValidTurnstileToken, acceptLanguage: "en");
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }

        // 423 locked
        using var locked = await PostLoginAsync(ip, email, ValidPassword, turnstileToken: ValidTurnstileToken, acceptLanguage: "en");
        var lockedBody = await ProblemAssert.IsAsync(locked, HttpStatusCode.Locked, "locked");
        Assert.Equal("Temporarily locked", lockedBody.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Thieu_IP_tra_500_internal_error_va_khong_ghi_login_lockouts()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var traceId = NewTraceId();

        using var response = await PostLoginAsync(clientIp: null, email, WrongPassword, traceId: traceId);

        await ProblemAssert.IsAsync(response, HttpStatusCode.InternalServerError, "internal_error");
        var traceLogs = host.Logs.Lines.Where(line => line.Contains(traceId, StringComparison.Ordinal)).ToArray();
        Assert.Contains(traceLogs, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase));

        await using var db = database.CreateContext();
        Assert.False(await db.LoginLockouts.AsNoTracking().AnyAsync(x => x.Email == email, Ct));
    }

    [Fact]
    public async Task Muoi_request_sai_song_song_khong_mat_lan_dem()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword);
        host.Turnstile.SetPassAll();

        var tasks = Enumerable.Range(0, 10)
            .Select(_ => PostLoginAsync(ip, email, WrongPassword, turnstileToken: ValidTurnstileToken))
            .ToArray();
        var responses = await Task.WhenAll(tasks);
        try
        {
            var recordedFailures = responses.Count(r => r.StatusCode == HttpStatusCode.Unauthorized);
            var lockedCount = responses.Count(r => r.StatusCode == HttpStatusCode.Locked);
            Assert.Equal(10, recordedFailures + lockedCount);
            Assert.True(recordedFailures >= 5, $"Kỳ vọng ít nhất 5 lần 401 nhưng chỉ có {recordedFailures}");

            var lockout = await GetLockoutAsync(email, ip);
            Assert.NotNull(lockout);
            Assert.Equal(recordedFailures, lockout.FailedCount);
            Assert.NotNull(lockout.LockedUntil);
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
    public async Task Hash_cu_IdentityV2_duoc_rehash_tu_dong_khi_dang_nhap_dung()
    {
        host.Clock.SetUtcNow(BaseTime);
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var v2Hasher = new PasswordHasher<User>(Options.Create(new PasswordHasherOptions
        {
            CompatibilityMode = PasswordHasherCompatibilityMode.IdentityV2,
        }));
        var now = host.Clock.GetUtcNow();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = now,
            DisplayName = "Lộc",
            SecurityStamp = "stamp",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var oldHash = v2Hasher.HashPassword(user, ValidPassword);
        user.PasswordHash = oldHash;

        await using (var db = database.CreateContext())
        {
            db.Users.Add(user);
            await db.SaveChangesAsync(Ct);
        }

        using var first = await PostLoginAsync(ip, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);

        await using (var db = database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.NotEqual(oldHash, updated.PasswordHash);
            // IdentityV3 bắt đầu bằng byte 0x01 ("AQ..." khi base64).
            Assert.StartsWith("AQ", updated.PasswordHash!, StringComparison.Ordinal);
        }

        using var second = await PostLoginAsync(ip, email, ValidPassword);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
    }

    [Fact]
    public async Task Rehash_khong_ghi_de_khi_hash_trong_DB_da_doi_giua_luc_doc_va_rehash()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        var v2Hasher = new PasswordHasher<User>(Options.Create(new PasswordHasherOptions
        {
            CompatibilityMode = PasswordHasherCompatibilityMode.IdentityV2,
        }));
        var now = host.Clock.GetUtcNow();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = now,
            DisplayName = "Lộc",
            SecurityStamp = "stamp",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var oldHash = v2Hasher.HashPassword(user, ValidPassword);
        user.PasswordHash = oldHash;
        var concurrentNewHash = new PasswordHasher<User>().HashPassword(user, "MatKhauMoi!456");

        await using (var db = database.CreateContext())
        {
            db.Users.Add(user);
            await db.SaveChangesAsync(Ct);
        }

        // Giả lập đổi/đặt lại mật khẩu xảy ra đúng giữa lúc đọc user và lúc rehash EXECUTE UPDATE.
        host.Hasher.SetOnVerify(verifiedUser =>
        {
            if (verifiedUser.Id != user.Id)
            {
                return;
            }

            using var concurrentDb = database.CreateContext();
            concurrentDb.Users
                .Where(u => u.Id == user.Id)
                .ExecuteUpdate(s => s.SetProperty(u => u.PasswordHash, concurrentNewHash));
        });

        try
        {
            using var response = await PostLoginAsync(ip, email, ValidPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        finally
        {
            host.Hasher.Reset();
        }

        await using (var db = database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(concurrentNewHash, updated.PasswordHash);
        }
    }

    // Bỏ bước so lại mật khẩu trong transaction thì đỏ: mật khẩu cũ mở được phiên sau khi đã đặt lại.
    [Fact]
    public async Task Mat_khau_doi_giua_luc_kiem_va_luc_tao_phien_thi_401_va_khong_co_phien()
    {
        var email = NewEmail();
        var ip = TestIpGenerator.NextIpv4();
        await AddUserWithPasswordAsync(email, ValidPassword, UiLanguage.Vi, UiTheme.System, "Lộc");
        host.Hasher.SetOnVerify(verifiedUser =>
        {
            if (verifiedUser.Email != email)
            {
                return;
            }

            using var concurrentDb = database.CreateContext();
            var newHash = new PasswordHasher<User>().HashPassword(verifiedUser, "MatKhauMoi!456");
            concurrentDb.Users
                .Where(u => u.Email == email)
                .ExecuteUpdate(s => s.SetProperty(u => u.PasswordHash, newHash));
        });

        try
        {
            using var response = await PostLoginAsync(ip, email, ValidPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        finally
        {
            host.Hasher.Reset();
        }

        await using (var db = database.CreateContext())
        {
            Assert.False(await db.Sessions.AnyAsync(s => db.Users.Any(u => u.Id == s.UserId && u.Email == email), Ct));
        }

        using var retry = await PostLoginAsync(ip, email, "MatKhauMoi!456");
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
    }

    private async Task FailThreeTimesAsync(string email, string ip)
    {
        for (var i = 1; i <= 3; i++)
        {
            using var fail = await PostLoginAsync(ip, email, WrongPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, fail.StatusCode);
        }
    }

    private async Task<HttpResponseMessage> PostLoginAsync(
        string? clientIp,
        string email,
        string password,
        string? turnstileToken = null,
        string? userAgent = null,
        string? xForwardedFor = null,
        string? acceptLanguage = null,
        string? traceId = null)
    {
        using var client = host.Api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        if (clientIp is not null)
        {
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, clientIp);
        }

        if (xForwardedFor is not null)
        {
            client.DefaultRequestHeaders.Add("X-Forwarded-For", xForwardedFor);
        }

        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        if (traceId is not null)
        {
            client.DefaultRequestHeaders.Add("traceparent", $"00-{traceId}-00f067aa0ba902b7-01");
        }

        return await client.PostAsJsonAsync("/api/auth/login", new
        {
            email,
            password,
            turnstileToken,
            userAgent,
        }, Ct);
    }

    private async Task<User> AddUserWithPasswordAsync(
        string email,
        string password,
        UiLanguage language = UiLanguage.Vi,
        UiTheme theme = UiTheme.System,
        string displayName = "Lộc")
    {
        var now = host.Clock.GetUtcNow();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = now,
            DisplayName = displayName,
            SecurityStamp = "stamp",
            UiLanguage = language,
            UiTheme = theme,
            CreatedAt = now,
            UpdatedAt = now,
        };
        user.PasswordHash = new PasswordHasher<User>().HashPassword(user, password);

        await using var db = database.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private async Task<LoginLockout?> GetLockoutAsync(string email, string ip)
    {
        var ipText = ClientIp.ToLimitKey(IPAddress.Parse(ip)).ToString();
        await using var db = database.CreateContext();
        return await db.LoginLockouts.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Email == email && x.Ip == ipText, Ct);
    }

    private static bool HasTurnstileRequiredTrue(JsonElement body) =>
        body.TryGetProperty("turnstileRequired", out var prop) && prop.ValueKind == JsonValueKind.True;

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(host.Logs.Lines, StringComparison.Ordinal, secrets);

    private static string NewEmail() => $"u-{Guid.NewGuid():N}@learnops.test";

    private static string NewTraceId() => Guid.NewGuid().ToString("N");

    /// <summary>Dùng chung một host cho cả lớp test để tránh tạo quá nhiều pool kết nối tới Postgres.</summary>
    public sealed class LoginApiHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public LogCollector Logs { get; } = new();

        public SwitchableTurnstileHandler Turnstile { get; } = new();

        public CountingPasswordHasher Hasher { get; } = new();

        public SessionInsertFailureInterceptor SessionInsertFault { get; } = new();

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
                builder.UseSetting("ConnectionStrings:Api", database.ApiConnectionString);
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
                    services.Remove(services.Single(service => service.ImplementationType == typeof(EmailWorker)));
                    services.AddSingleton<IStartupFilter, WhoAmIPipeline>();
                });
                builder.ConfigureTestServices(services =>
                {
                    // Trả wrapper mới mỗi lần để IHttpClientFactory không dispose handler dùng chung.
                    services.AddHttpClient<ITurnstileVerifier, LearnOps.Api.Modules.Platform.Turnstile.TurnstileVerifier>()
                        .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(Turnstile));
                    services.RemoveAll<IPasswordHasher<User>>();
                    services.AddSingleton<IPasswordHasher<User>>(Hasher);
                    services.AddDbContext<LearnOpsDbContext>(options => options.AddInterceptors(SessionInsertFault));
                });
            });

            Api.CreateClient().Dispose();
            return ValueTask.CompletedTask;
        }

        public async ValueTask DisposeAsync() => await Api.DisposeAsync();
    }

    public sealed class SwitchableTurnstileHandler : HttpMessageHandler
    {
        private volatile Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _behavior = PassAll;

        public void SetPassAll() => _behavior = PassAll;

        public void SetHttpStatus(HttpStatusCode status) =>
            _behavior = (_, _) => Task.FromResult(new HttpResponseMessage(status));

        public void SetAcceptOnly(string expectedToken) =>
            _behavior = async (request, ct) =>
            {
                var body = await request.Content!.ReadAsStringAsync(ct);
                var ok = body.Contains($"response={Uri.EscapeDataString(expectedToken)}", StringComparison.Ordinal);
                return JsonOk(ok);
            };

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            _behavior(request, cancellationToken);

        private static Task<HttpResponseMessage> PassAll(HttpRequestMessage _, CancellationToken __) =>
            Task.FromResult(JsonOk(true));

        private static HttpResponseMessage JsonOk(bool success) => new(HttpStatusCode.OK)
        {
            Content = new StringContent(success ? """{"success":true}""" : """{"success":false}""", Encoding.UTF8, "application/json"),
        };
    }

    private sealed class NonDisposingHandler(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        protected override void Dispose(bool disposing)
        {
            // Không dispose inner handler dùng chung khi IHttpClientFactory xoay vòng handler.
        }
    }

    public sealed class CountingPasswordHasher : IPasswordHasher<User>
    {
        private readonly PasswordHasher<User> _inner = new();
        private volatile Action<User>? _onVerify;
        private int _verifyCalls;

        public int VerifyCalls => Volatile.Read(ref _verifyCalls);

        public void SetOnVerify(Action<User>? callback) => _onVerify = callback;

        public void Reset()
        {
            Interlocked.Exchange(ref _verifyCalls, 0);
            _onVerify = null;
        }

        public string HashPassword(User user, string password) => _inner.HashPassword(user, password);

        public PasswordVerificationResult VerifyHashedPassword(User user, string hashedPassword, string providedPassword)
        {
            Interlocked.Increment(ref _verifyCalls);
            var result = _inner.VerifyHashedPassword(user, hashedPassword, providedPassword);
            _onVerify?.Invoke(user);
            return result;
        }
    }

    public sealed class SessionInsertFailureInterceptor : DbCommandInterceptor
    {
        private Guid? _targetUserId;

        public void FailForUser(Guid userId) => _targetUserId = userId;

        public void Reset() => _targetUserId = null;

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            ThrowIfMatched(command);
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            ThrowIfMatched(command);
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private void ThrowIfMatched(DbCommand command)
        {
            if (_targetUserId is not { } userId)
            {
                return;
            }

            if (command.CommandText.Contains("INSERT INTO sessions", StringComparison.OrdinalIgnoreCase)
                && command.Parameters.Cast<DbParameter>().Any(p => Equals(p.Value, userId)))
            {
                throw new InvalidOperationException("Giả lập lỗi DB khi ghi phiên đăng nhập.");
            }
        }
    }

    private sealed class WhoAmIPipeline : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            next(app);
            app.Map("/test/whoami", branch => branch.Run(async context =>
            {
                if (context.User.Identity?.IsAuthenticated != true)
                {
                    await context.ChallengeAsync();
                    return;
                }

                await context.Response.WriteAsJsonAsync(new { userId = context.User.FindFirst("sub")?.Value });
            }));
        };
    }
}
