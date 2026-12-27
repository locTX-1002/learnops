using System.Collections.Concurrent;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.PasswordChange;
using LearnOps.Api.Modules.Accounts.Sessions;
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

// FR-10, FR-12, UC-03, BR-01, BR-03, TC-50, TC-60, TC-127, TC-149, TC-152, NFR-07.
public sealed partial class PasswordChangeTests : IClassFixture<PasswordChangeTests.PasswordChangeHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 22, 10, 0, 0, TimeSpan.Zero);
    private const string OldPassword = "Old@2026-Strong-Password";
    private const string NewPassword = "New@2026-Strong-Password";
    private const string WrongPassword = "Wrong@2026-Password";

    private readonly SignupDatabase database;
    private readonly PasswordChangeHost host;

    public PasswordChangeTests(PasswordChangeHost host)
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
    public async Task TC60_TC127_Dang_nhap_11_phut_truoc_doi_mat_khau_403_xac_thuc_lai_204_gui_lai_doi_204()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        // Làm mới token lúc +7 phút để JWT sống tới +12 phút, claim auth_time vẫn ở BaseTime.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(7));
        var refreshed = await RefreshAndGetTokensAsync(ip, session.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(11));

        using (var reauthNeededVi = await PostChangeAsync(ip, refreshed.AccessToken, OldPassword, NewPassword, acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(reauthNeededVi, HttpStatusCode.Forbidden, "reauth_required");
            Assert.Equal("Cần xác thực lại", body.GetProperty("title").GetString());
        }

        using (var reauthNeededEn = await PostChangeAsync(ip, refreshed.AccessToken, OldPassword, NewPassword, acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(reauthNeededEn, HttpStatusCode.Forbidden, "reauth_required");
            Assert.Equal("Re-authentication required", body.GetProperty("title").GetString());
        }

        using (var reauth = await PostReauthAsync(ip, refreshed.AccessToken, OldPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, reauth.StatusCode);
        }

        // Gửi lại đúng request đổi mật khẩu bằng cùng access token cũ.
        using (var retry = await PostChangeAsync(ip, refreshed.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, retry.StatusCode);
        }

        AssertLogsDoNotContain(user.Email, OldPassword, NewPassword, session.AccessToken, refreshed.AccessToken, ip);
    }

    [Fact]
    public async Task Access_token_cap_truoc_khi_xac_thuc_lai_van_doi_mat_khau_duoc_vi_doc_DB()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        // Cấp access token mới ở +7 phút: token sống tới +12 phút nhưng claim auth_time vẫn là BaseTime.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(7));
        var tokenBeforeReauth = await RefreshAndGetTokensAsync(ip, session.RefreshToken);
        var claimAuthTime = ReadJwtAuthTime(tokenBeforeReauth.AccessToken);
        Assert.Equal(BaseTime.ToUnixTimeSeconds(), claimAuthTime);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(10).AddSeconds(1));
        using (var blocked = await PostChangeAsync(ip, tokenBeforeReauth.AccessToken, OldPassword, NewPassword))
        {
            await ProblemAssert.IsAsync(blocked, HttpStatusCode.Forbidden, "reauth_required");
        }

        using (var reauth = await PostReauthAsync(ip, tokenBeforeReauth.AccessToken, OldPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, reauth.StatusCode);
        }

        // Không làm mới token: claim auth_time trong JWT vẫn cũ, nhưng DB đã cập nhật nên đổi được.
        Assert.Equal(BaseTime.ToUnixTimeSeconds(), ReadJwtAuthTime(tokenBeforeReauth.AccessToken));
        using (var changed = await PostChangeAsync(ip, tokenBeforeReauth.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        }
    }

    [Fact]
    public async Task Bien_cua_so_10_phut_9_59_va_10_00_tra_204_10_01_tra_403()
    {
        // Mốc 9:59 -> 204.
        var u1 = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var s1 = await LoginAndGetTokensAsync(ip1, u1.Email, OldPassword);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(6));
        var r1 = await RefreshAndGetTokensAsync(ip1, s1.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(9).AddSeconds(59));
        using (var res959 = await PostChangeAsync(ip1, r1.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, res959.StatusCode);
        }

        // Mốc đúng 10:00 -> 204 (giết mutant <= thành <).
        host.Clock.SetUtcNow(BaseTime);
        var u2 = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip2 = TestIpGenerator.NextIpv4();
        var s2 = await LoginAndGetTokensAsync(ip2, u2.Email, OldPassword);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(6));
        var r2 = await RefreshAndGetTokensAsync(ip2, s2.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(10));
        using (var res1000 = await PostChangeAsync(ip2, r2.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, res1000.StatusCode);
        }

        // Mốc 10:01 -> 403.
        host.Clock.SetUtcNow(BaseTime);
        var u3 = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip3 = TestIpGenerator.NextIpv4();
        var s3 = await LoginAndGetTokensAsync(ip3, u3.Email, OldPassword);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(6));
        var r3 = await RefreshAndGetTokensAsync(ip3, s3.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(10).AddSeconds(1));
        using (var res1001 = await PostChangeAsync(ip3, r3.AccessToken, OldPassword, NewPassword))
        {
            await ProblemAssert.IsAsync(res1001, HttpStatusCode.Forbidden, "reauth_required");
        }
    }

    [Fact]
    public async Task TC50_Doi_mat_khau_o_trinh_duyet_1_sai_roi_dung_thu_hoi_trinh_duyet_2_giu_trinh_duyet_1()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var oldStamp = user.SecurityStamp;
        var oldHash = user.PasswordHash;
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();

        var browser1 = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var browser2 = await LoginAndGetTokensAsync(ip2, user.Email, OldPassword);

        // Lần đầu sai mật khẩu cũ -> 400 lỗi ở trường currentPassword.
        using (var wrong = await PostChangeAsync(ip1, browser1.AccessToken, WrongPassword, NewPassword))
        {
            var body = await ProblemAssert.IsAsync(wrong, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("currentPassword").EnumerateArray().Select(x => x.GetString()).ToArray();
            Assert.Contains("Mật khẩu hiện tại không đúng.", messages);
        }

        // Lần sau đúng mật khẩu cũ -> 204.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var ok = await PostChangeAsync(ip1, browser1.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
            Assert.Empty(await ok.Content.ReadAsByteArrayAsync(Ct));
        }

        await using (var db = database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.NotEqual(oldHash, updated.PasswordHash);
            Assert.NotEqual(oldStamp, updated.SecurityStamp);
            Assert.Equal(BaseTime.AddMinutes(2), updated.UpdatedAt);

            var s1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser1.SessionId, Ct);
            var s2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser2.SessionId, Ct);
            Assert.Null(s1.RevokedAt);
            Assert.Equal(BaseTime.AddMinutes(2), s2.RevokedAt);
            Assert.Equal(SessionRevokeReason.PasswordChanged, s2.RevokeReason);

            var rt1 = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == browser1.SessionId, Ct);
            var rt2 = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == browser2.SessionId, Ct);
            Assert.Null(rt1.UsedAt);
            Assert.Equal(BaseTime.AddMinutes(2), rt2.UsedAt);
        }

        // Trình duyệt 2: cả refresh lẫn access token đều bị từ chối.
        using (var r2 = await PostRefreshAsync(ip2, browser2.RefreshToken))
        {
            await ProblemAssert.IsAsync(r2, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var w2 = await GetWhoAmIAsync(ip2, browser2.AccessToken))
        {
            Assert.Equal(HttpStatusCode.Unauthorized, w2.StatusCode);
        }

        // Trình duyệt 1: vẫn gọi API và refresh được.
        using (var w1 = await GetWhoAmIAsync(ip1, browser1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, w1.StatusCode);
        }

        using (var r1 = await PostRefreshAsync(ip1, browser1.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, r1.StatusCode);
        }

        // Đăng nhập mật khẩu mới -> 200, mật khẩu cũ -> 401.
        using (var loginNew = await PostLoginAsync(ip2, user.Email, NewPassword))
        {
            Assert.Equal(HttpStatusCode.OK, loginNew.StatusCode);
        }

        using (var loginOld = await PostLoginAsync(ip2, user.Email, OldPassword))
        {
            await ProblemAssert.IsAsync(loginOld, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        AssertLogsDoNotContain(
            user.Email, OldPassword, NewPassword, WrongPassword,
            browser1.AccessToken, browser1.RefreshToken, browser2.AccessToken, browser2.RefreshToken, ip1, ip2);
    }

    [Fact]
    public async Task TC149a_b_c_Sai_mat_khau_cu_5_lan_lan_6_dung_423_IP1_423_IP2_200_phien_hien_tai_van_dung_duoc()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var logsBefore = host.Logs.Lines.Count;

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostChangeAsync(ip1, session.AccessToken, WrongPassword, NewPassword);
            var body = await ProblemAssert.IsAsync(fail, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));
            if (i < 5)
            {
                Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line => line.Contains("khóa", StringComparison.OrdinalIgnoreCase));
            }
        }

        Assert.Contains(host.Logs.Lines.Skip(logsBefore), line => line.Contains("Tạm khóa", StringComparison.OrdinalIgnoreCase));

        // Lần 6 gõ đúng mật khẩu cũ -> 423 retryAfterSeconds = 900, mật khẩu không đổi, có log cảnh báo tạm khóa.
        var logsBeforeLocked = host.Logs.Lines.Count;
        using (var locked = await PostChangeAsync(ip1, session.AccessToken, OldPassword, NewPassword))
        {
            var body = await ProblemAssert.IsAsync(locked, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        Assert.Contains(host.Logs.Lines.Skip(logsBeforeLocked), line => line.Contains("đang tạm khóa", StringComparison.OrdinalIgnoreCase));

        // IP 1 đăng nhập đúng -> 423; IP 2 đăng nhập đúng -> 200.
        using (var loginIp1 = await PostLoginAsync(ip1, user.Email, OldPassword))
        {
            var body = await ProblemAssert.IsAsync(loginIp1, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        using (var loginIp2 = await PostLoginAsync(ip2, user.Email, OldPassword))
        {
            Assert.Equal(HttpStatusCode.OK, loginIp2.StatusCode);
        }

        // Phiên hiện tại vẫn gọi API khác bình thường.
        using (var whoAmI = await GetWhoAmIAsync(ip1, session.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, whoAmI.StatusCode);
        }

        // Kiểm biên 14:59 (423), 15:00 (hết khóa), 15:01 (hết khóa).
        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        var s4 = await RefreshAndGetTokensAsync(ip1, session.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(8));
        var s8 = await RefreshAndGetTokensAsync(ip1, s4.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(12));
        var s12 = await RefreshAndGetTokensAsync(ip1, s8.RefreshToken);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(14).AddSeconds(59));
        using (var reauthBefore = await PostReauthAsync(ip1, s12.AccessToken, OldPassword))
        {
            var body = await ProblemAssert.IsAsync(reauthBefore, HttpStatusCode.Locked, "locked");
            Assert.Equal(1, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(15));
        using (var reauthExact = await PostReauthAsync(ip1, s12.AccessToken, OldPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, reauthExact.StatusCode);
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(15).AddSeconds(1));
        using (var changeAfter = await PostChangeAsync(ip1, s12.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, changeAfter.StatusCode);
        }

        AssertLogsDoNotContain(
            user.Email, OldPassword, NewPassword, WrongPassword,
            session.AccessToken, session.RefreshToken, s12.AccessToken, ip1, ip2);
    }

    [Fact]
    public async Task TC152_Mat_khau_moi_7_129_tra_400_khong_doi_8_128_tra_204()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        foreach (var badNew in new[] { new string('a', 7), new string('a', 129) })
        {
            using var res = await PostChangeAsync(ip, session.AccessToken, OldPassword, badNew);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("newPassword", out _));
        }

        await using (var db = database.CreateContext())
        {
            var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(user.PasswordHash, still.PasswordHash);
        }

        var len8 = "Aa1!Bb2@";
        Assert.Equal(8, len8.Length);
        using (var ok8 = await PostChangeAsync(ip, session.AccessToken, OldPassword, len8))
        {
            Assert.Equal(HttpStatusCode.NoContent, ok8.StatusCode);
        }

        var len128 = new string('B', 128);
        using (var ok128 = await PostChangeAsync(ip, session.AccessToken, len8, len128))
        {
            Assert.Equal(HttpStatusCode.NoContent, ok128.StatusCode);
        }
    }

    [Fact]
    public async Task HIBP_bao_lo_tra_400_password_pwned_khong_doi_va_khong_tang_bo_dem()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        var leaked = "Leaked@2026-Password";
        host.Hibp.SetPwned(leaked);

        using var res = await PostChangeAsync(ip, session.AccessToken, OldPassword, leaked);
        await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "password_pwned");

        await using var db = database.CreateContext();
        var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(user.PasswordHash, still.PasswordHash);
        Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
    }

    [Fact]
    public async Task HIBP_loi_cho_qua_204_va_ghi_log_canh_bao()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        var logsBefore = host.Logs.Lines.Count;

        host.Hibp.SetStatusCode(HttpStatusCode.InternalServerError);
        using var res = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        Assert.Contains(host.Logs.Lines.Skip(logsBefore), line => line.Contains("HIBP", StringComparison.OrdinalIgnoreCase));
        await using var db = database.CreateContext();
        var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.NotEqual(user.PasswordHash, updated.PasswordHash);

        AssertLogsDoNotContain(user.Email, OldPassword, NewPassword, session.AccessToken, session.RefreshToken, ip);
    }

    [Fact]
    public async Task Thu_tu_kiem_mat_khau_cu_sai_va_mat_khau_moi_da_lo_tra_400_currentPassword_khong_goi_HIBP()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        var leaked = "Leaked@2026-Order-Check";
        host.Hibp.SetPwned(leaked);

        using var res = await PostChangeAsync(ip, session.AccessToken, WrongPassword, leaked);
        var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        var messages = body.GetProperty("errors").GetProperty("currentPassword").EnumerateArray().Select(x => x.GetString()).ToArray();
        Assert.Contains("Mật khẩu hiện tại không đúng.", messages);
        Assert.Equal(0, host.Hibp.CallCount);

        await using var db = database.CreateContext();
        var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(user.PasswordHash, still.PasswordHash);
        var lockout = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(1, lockout.FailedCount);
        Assert.Null(lockout.LockedUntil);
    }

    [Fact]
    public async Task Doi_mat_khau_tai_khoan_A_khong_anh_huong_phien_refresh_token_va_hash_cua_tai_khoan_B()
    {
        var userA = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var userB = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var oldHashB = userB.PasswordHash;
        var oldStampB = userB.SecurityStamp;

        var ipA = TestIpGenerator.NextIpv4();
        var ipB1 = TestIpGenerator.NextIpv4();
        var ipB2 = TestIpGenerator.NextIpv4();
        var sessionA = await LoginAndGetTokensAsync(ipA, userA.Email, OldPassword);
        var sessionB1 = await LoginAndGetTokensAsync(ipB1, userB.Email, OldPassword);
        var sessionB2 = await LoginAndGetTokensAsync(ipB2, userB.Email, OldPassword);

        using (var changed = await PostChangeAsync(ipA, sessionA.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var stillB = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userB.Id, Ct);
            Assert.Equal(oldHashB, stillB.PasswordHash);
            Assert.Equal(oldStampB, stillB.SecurityStamp);

            var sB1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionB1.SessionId, Ct);
            var sB2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == sessionB2.SessionId, Ct);
            Assert.Null(sB1.RevokedAt);
            Assert.Null(sB1.RevokeReason);
            Assert.Null(sB2.RevokedAt);
            Assert.Null(sB2.RevokeReason);

            var rtB1 = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == sessionB1.SessionId, Ct);
            var rtB2 = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == sessionB2.SessionId, Ct);
            Assert.Null(rtB1.UsedAt);
            Assert.Null(rtB2.UsedAt);
        }

        using (var wB1 = await GetWhoAmIAsync(ipB1, sessionB1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, wB1.StatusCode);
        }

        using (var rB1 = await PostRefreshAsync(ipB1, sessionB1.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, rB1.StatusCode);
        }

        using (var wB2 = await GetWhoAmIAsync(ipB2, sessionB2.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, wB2.StatusCode);
        }

        using (var rB2 = await PostRefreshAsync(ipB2, sessionB2.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, rB2.StatusCode);
        }
    }

    [Fact]
    public async Task Phien_da_thu_hoi_hoac_thieu_token_tra_401_unauthenticated()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        using (var noAuth = host.Api.CreateBffClient(clientIp: ip))
        {
            using var res = await noAuth.PostAsJsonAsync(
                "/api/auth/password/change",
                new { currentPassword = OldPassword, newPassword = NewPassword },
                Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var logoutClient = host.Api.CreateBffClient(clientIp: ip))
        {
            logoutClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            using var logout = await logoutClient.PostAsync("/api/auth/logout", null, Ct);
            Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        }

        using (var afterLogout = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword))
        {
            await ProblemAssert.IsAsync(afterLogout, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        await using var db = database.CreateContext();
        var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(user.PasswordHash, still.PasswordHash);
    }

    [Fact]
    public async Task Thu_tu_kiem_qua_10_phut_va_mat_khau_7_ky_tu_tra_403()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(7));
        var r = await RefreshAndGetTokensAsync(ip, session.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(11));

        using var res = await PostChangeAsync(ip, r.AccessToken, OldPassword, new string('a', 7));
        await ProblemAssert.IsAsync(res, HttpStatusCode.Forbidden, "reauth_required");
    }

    [Fact]
    public async Task Thu_tu_kiem_dang_khoa_va_mat_khau_7_ky_tu_tra_400()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        await LockByWrongChangeAsync(ip, session.AccessToken);

        using var res = await PostChangeAsync(ip, session.AccessToken, OldPassword, new string('a', 7));
        var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty("newPassword", out _));
    }

    [Fact]
    public async Task Thu_tu_kiem_dang_khoa_va_mat_khau_cu_dung_tra_423_khong_doi_mat_khau()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        await LockByWrongChangeAsync(ip, session.AccessToken);

        using var res = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword);
        var body = await ProblemAssert.IsAsync(res, HttpStatusCode.Locked, "locked");
        Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());

        await using var db = database.CreateContext();
        var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(user.PasswordHash, still.PasswordHash);
    }

    [Fact]
    public async Task Doi_thanh_cong_khi_bo_dem_dang_4_reset_bo_dem_ve_0()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        for (var i = 1; i <= 4; i++)
        {
            using var fail = await PostChangeAsync(ip, session.AccessToken, WrongPassword, NewPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var ok = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
        }

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email && x.Ip == ip, Ct));
    }

    [Fact]
    public async Task Bo_dem_chung_dang_nhap_xac_thuc_lai_va_doi_mat_khau_va_chuan_hoa_IPv4_mapped()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var mappedIp = $"::ffff:{ip}";
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        for (var i = 1; i <= 3; i++)
        {
            using var failLogin = await PostLoginAsync(ip, user.Email, WrongPassword);
            await ProblemAssert.IsAsync(failLogin, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        using (var failReauth = await PostReauthAsync(mappedIp, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(failReauth, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // Lần 5: gọi trực tiếp PasswordChangeService với IPv4-mapped IPv6 -> khóa.
        using (var scope = host.Api.Services.CreateScope())
        {
            var service = scope.ServiceProvider.GetRequiredService<PasswordChangeService>();
            var direct = await service.ChangeAsync(user.Id, session.SessionId, WrongPassword, NewPassword, IPAddress.Parse(mappedIp), Ct);
            Assert.Equal(PasswordChangeFailureKind.CurrentPasswordIncorrect, direct.Failure);
        }

        using (var blocked = await PostChangeAsync(mappedIp, session.AccessToken, OldPassword, NewPassword))
        {
            var body = await ProblemAssert.IsAsync(blocked, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }
    }

    [Fact]
    public async Task Dang_xuat_giua_chung_khi_dang_kiem_HIBP_tra_401_khong_doi_mat_khau_giu_phien_khac()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var oldHash = user.PasswordHash;
        var oldStamp = user.SecurityStamp;
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var browser1 = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var browser2 = await LoginAndGetTokensAsync(ip2, user.Email, OldPassword);

        using var blockingHibp = new BlockingHibpHandler();
        await using var customApi = CreateCustomHost(database.ApiConnectionString, hibpHandler: blockingHibp);

        using var changeClient = customApi.CreateBffClient(clientIp: ip1);
        changeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
        var changeTask = changeClient.PostAsJsonAsync(
            "/api/auth/password/change",
            new { currentPassword = OldPassword, newPassword = NewPassword },
            Ct);

        try
        {
            await blockingHibp.Entered.WaitAsync(TimeSpan.FromSeconds(5), Ct);

            using var logoutClient = customApi.CreateBffClient(clientIp: ip1);
            logoutClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
            using var logoutRes = await logoutClient.PostAsync("/api/auth/logout", null, Ct);
            Assert.Equal(HttpStatusCode.NoContent, logoutRes.StatusCode);

            blockingHibp.Release();
        }
        finally
        {
            blockingHibp.Release();
        }

        using (var changeRes = await changeTask)
        {
            await ProblemAssert.IsAsync(changeRes, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        await using (var db = database.CreateContext())
        {
            var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(oldHash, still.PasswordHash);
            Assert.Equal(oldStamp, still.SecurityStamp);

            var s1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser1.SessionId, Ct);
            Assert.NotNull(s1.RevokedAt);
            Assert.Equal(SessionRevokeReason.Logout, s1.RevokeReason);

            var s2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser2.SessionId, Ct);
            Assert.Null(s2.RevokedAt);
            Assert.Null(s2.RevokeReason);

            var rt2 = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == browser2.SessionId, Ct);
            Assert.Null(rt2.UsedAt);
        }

        using (var w2 = await GetWhoAmIAsync(ip2, browser2.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, w2.StatusCode);
        }

        using (var r2 = await PostRefreshAsync(ip2, browser2.RefreshToken))
        {
            Assert.Equal(HttpStatusCode.OK, r2.StatusCode);
        }
    }

    [Fact]
    public async Task Hai_request_doi_mat_khau_cung_luc_dung_1_lan_204_1_lan_400_khong_tang_bo_dem()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);
        var pwd1 = "RaceOne@2026-Strong";
        var pwd2 = "RaceTwo@2026-Strong";

        var interceptor = new PasswordChangeLockWaitInterceptor(database.ApiConnectionString);
        await using var raceApi = CreateCustomHost(database.ApiConnectionString, interceptor);

        using var c1 = raceApi.CreateBffClient(clientIp: ip);
        using var c2 = raceApi.CreateBffClient(clientIp: ip);
        c1.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        c2.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        interceptor.Armed = true;
        var t1 = c1.PostAsJsonAsync("/api/auth/password/change", new { currentPassword = OldPassword, newPassword = pwd1 }, Ct);
        var t2 = c2.PostAsJsonAsync("/api/auth/password/change", new { currentPassword = OldPassword, newPassword = pwd2 }, Ct);
        var responses = await Task.WhenAll(t1, t2);

        try
        {
            Assert.True(interceptor.ObservedLockWait, "Interceptor phải quan sát được request thứ hai chờ khóa trên UPDATE users.");
            var statuses = responses.Select(r => r.StatusCode).Order().ToArray();
            Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.BadRequest], statuses);

            var bad = responses.Single(r => r.StatusCode == HttpStatusCode.BadRequest);
            var body = await ProblemAssert.IsAsync(bad, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));

            var winnerPassword = responses[0].StatusCode == HttpStatusCode.NoContent ? pwd1 : pwd2;
            var loserPassword = responses[0].StatusCode == HttpStatusCode.NoContent ? pwd2 : pwd1;

            await using var db = database.CreateContext();
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            var hasher = new PasswordHasher<User>();
            Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, winnerPassword));
            Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, loserPassword));
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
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
    public async Task Loi_khi_thu_hoi_phien_rollback_toan_bo_khong_doi_mat_khau_giu_phien_khac()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var oldStamp = user.SecurityStamp;
        var oldHash = user.PasswordHash;
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var browser1 = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);
        var browser2 = await LoginAndGetTokensAsync(ip2, user.Email, OldPassword);

        await using (var failingApi = CreateCustomHost(database.ApiConnectionString, new FailSessionRevokeInterceptor()))
        {
            using var client = failingApi.CreateBffClient(clientIp: ip1);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
            using var res = await client.PostAsJsonAsync(
                "/api/auth/password/change",
                new { currentPassword = OldPassword, newPassword = NewPassword },
                Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
        }

        await using var db = database.CreateContext();
        var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(oldHash, still.PasswordHash);
        Assert.Equal(oldStamp, still.SecurityStamp);

        var otherSession = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser2.SessionId, Ct);
        Assert.Null(otherSession.RevokedAt);
        Assert.Null(otherSession.RevokeReason);
        var otherRt = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == browser2.SessionId, Ct);
        Assert.Null(otherRt.UsedAt);
    }

    [Fact]
    public async Task Thieu_currentPassword_hoac_newPassword_tra_400_dung_truong()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        using (var missingCurrent = await PostChangeAsync(ip, session.AccessToken, "", NewPassword))
        {
            var body = await ProblemAssert.IsAsync(missingCurrent, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("currentPassword").EnumerateArray().Select(x => x.GetString()).ToArray();
            Assert.Contains("Mật khẩu hiện tại không được để trống.", messages);
            Assert.False(body.GetProperty("errors").TryGetProperty("newPassword", out _));
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
        }

        using (var missingNew = await PostChangeAsync(ip, session.AccessToken, OldPassword, null))
        {
            var body = await ProblemAssert.IsAsync(missingNew, HttpStatusCode.BadRequest, "validation_failed");
            Assert.False(body.GetProperty("errors").TryGetProperty("currentPassword", out _));
            Assert.True(body.GetProperty("errors").TryGetProperty("newPassword", out _));
        }

        using (var missingBoth = await PostChangeAsync(ip, session.AccessToken, null, ""))
        {
            var body = await ProblemAssert.IsAsync(missingBoth, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));
            Assert.True(body.GetProperty("errors").TryGetProperty("newPassword", out _));
        }

        using (var currentTooLong = await PostChangeAsync(ip, session.AccessToken, new string('c', 129), NewPassword))
        {
            var body = await ProblemAssert.IsAsync(currentTooLong, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("currentPassword").EnumerateArray().Select(e => e.GetString()).ToArray();
            Assert.Contains("Mật khẩu tối đa 128 ký tự.", messages);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
        }

        // Mật khẩu hiện tại đúng 128 ký tự phải được chấp nhận (giết mutant > thành >=).
        var maxCurrent = new string('M', 128);
        var maxUser = await SeedUserAsync(NewEmail(), maxCurrent, UiLanguage.Vi);
        var maxSession = await LoginAndGetTokensAsync(TestIpGenerator.NextIpv4(), maxUser.Email, maxCurrent);
        using (var okMaxCurrent = await PostChangeAsync(TestIpGenerator.NextIpv4(), maxSession.AccessToken, maxCurrent, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, okMaxCurrent.StatusCode);
        }
    }

    [Fact]
    public async Task Tai_khoan_khong_co_password_hash_tra_400_va_tang_bo_dem()
    {
        var user = await SeedUserWithoutPasswordAsync(NewEmail(), UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var tokens = await CreateSessionForUserAsync(user.Id, ip);

        using var res = await PostChangeAsync(ip, tokens.AccessToken, OldPassword, NewPassword);
        var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));

        await using var db = database.CreateContext();
        var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(1, row.FailedCount);
    }

    [Fact]
    public async Task Mat_khau_moi_trung_mat_khau_cu_va_tai_khoan_PendingDeletion_van_doi_duoc_204()
    {
        var sameUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var sameIp = TestIpGenerator.NextIpv4();
        var sameSession = await LoginAndGetTokensAsync(sameIp, sameUser.Email, OldPassword);
        using (var sameRes = await PostChangeAsync(sameIp, sameSession.AccessToken, OldPassword, OldPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, sameRes.StatusCode);
        }

        var pendingUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi, AccountStatus.PendingDeletion);
        var pendingIp = TestIpGenerator.NextIpv4();
        var pendingSession = await LoginAndGetTokensAsync(pendingIp, pendingUser.Email, OldPassword);
        using (var pendingRes = await PostChangeAsync(pendingIp, pendingSession.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, pendingRes.StatusCode);
        }
    }

    [Fact]
    public async Task Thieu_IP_tra_500_internal_error_khi_doi_mat_khau()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var session = await LoginAndGetTokensAsync(TestIpGenerator.NextIpv4(), user.Email, OldPassword);

        using var client = host.Api.CreateBffClient(clientIp: null);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        using var res = await client.PostAsJsonAsync(
            "/api/auth/password/change",
            new { currentPassword = OldPassword, newPassword = NewPassword },
            Ct);
        await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
    }

    [Fact]
    public async Task Doi_mat_khau_thanh_cong_vo_hieu_link_dat_lai_con_han_tra_410()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var otherUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        var userToken = await RequestAndDispatchResetAsync(user.Email, ip);
        var otherToken = await RequestAndDispatchResetAsync(otherUser.Email, TestIpGenerator.NextIpv4());

        using (var beforeCheck = await GetResetLinkAsync(ip, userToken))
        {
            Assert.Equal(HttpStatusCode.OK, beforeCheck.StatusCode);
        }

        var changeTime = BaseTime.AddMinutes(2);
        host.Clock.SetUtcNow(changeTime);

        using (var changed = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var userTokenRow = await db.OneTimeTokens.AsNoTracking()
                .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(userToken), Ct);
            Assert.Equal(changeTime, userTokenRow.ExpiresAt);
            Assert.Null(userTokenRow.UsedAt);

            var otherTokenRow = await db.OneTimeTokens.AsNoTracking()
                .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(otherToken), Ct);
            Assert.Equal(BaseTime.AddMinutes(30), otherTokenRow.ExpiresAt);
            Assert.Null(otherTokenRow.UsedAt);
        }

        using (var checkGone = await GetResetLinkAsync(ip, userToken))
        {
            await ProblemAssert.IsAsync(checkGone, HttpStatusCode.Gone, "link_expired");
        }

        const string anotherPassword = "Another@2026-Strong";
        using (var completeGone = await PostResetCompleteAsync(ip, userToken, anotherPassword))
        {
            await ProblemAssert.IsAsync(completeGone, HttpStatusCode.Gone, "link_expired");
        }

        using (var otherCheck = await GetResetLinkAsync(TestIpGenerator.NextIpv4(), otherToken))
        {
            Assert.Equal(HttpStatusCode.OK, otherCheck.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            var hasher = new PasswordHasher<User>();
            Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, NewPassword));
            Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, anotherPassword));
        }
    }

    [Fact]
    public async Task Doi_mat_khau_thanh_cong_huy_email_dat_lai_cho_gui_khong_dung_email_loai_khac()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var otherUser = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        using (var reqRes = await PostResetRequestAsync(ip, user.Email))
        {
            Assert.Equal(HttpStatusCode.Accepted, reqRes.StatusCode);
        }

        Guid queuedResetId;
        var deferredResetId = Guid.CreateVersion7();
        var signupLinkId = Guid.CreateVersion7();
        var alertId = Guid.CreateVersion7();
        var otherResetId = Guid.CreateVersion7();
        var sendingResetId = Guid.CreateVersion7();
        var claimedUntil = BaseTime.AddMinutes(2);
        byte[] alertSealed = [4, 5, 6];

        await using (var db = database.CreateContext())
        {
            queuedResetId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);

            await db.EmailOutbox
                .Where(x => x.Id == queuedResetId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.ContentSealed, new byte[] { 1, 2, 3 }), Ct);

            db.EmailOutbox.AddRange(
                new OutboxEmail
                {
                    Id = deferredResetId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.ResetPassword,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.ResetPassword),
                    Status = EmailStatus.Deferred,
                    ContentSealed = [7, 8, 9],
                    ScheduledFor = BaseTime.AddHours(1),
                    ExpiresAt = BaseTime.AddHours(2),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = signupLinkId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.SignupLink,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.SignupLink),
                    Status = EmailStatus.Queued,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = alertId,
                    UserId = user.Id,
                    ToEmail = user.Email,
                    Kind = EmailKind.TokenReuseAlert,
                    Language = user.UiLanguage,
                    Priority = EmailPolicy.Priority(EmailKind.TokenReuseAlert),
                    Status = EmailStatus.Queued,
                    ContentSealed = alertSealed,
                    ScheduledFor = BaseTime,
                    ExpiresAt = BaseTime.AddMinutes(30),
                    CreatedAt = BaseTime,
                },
                new OutboxEmail
                {
                    Id = otherResetId,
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
                    Id = sendingResetId,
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

        Guid[] seededIds = [queuedResetId, deferredResetId, signupLinkId, alertId, otherResetId, sendingResetId];
        try
        {
            using (var changed = await PostChangeAsync(ip, session.AccessToken, OldPassword, NewPassword))
            {
                Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
            }

            await using var db = database.CreateContext();
            var queuedReset = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedResetId, Ct);
            Assert.Equal(EmailStatus.Expired, queuedReset.Status);
            Assert.Null(queuedReset.ContentSealed);

            var deferredReset = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == deferredResetId, Ct);
            Assert.Equal(EmailStatus.Expired, deferredReset.Status);
            Assert.Null(deferredReset.ContentSealed);

            var signupLink = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == signupLinkId, Ct);
            Assert.Equal(EmailStatus.Queued, signupLink.Status);

            var alert = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == alertId, Ct);
            Assert.Equal(EmailStatus.Queued, alert.Status);
            Assert.Equal(alertSealed, alert.ContentSealed);

            var otherReset = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == otherResetId, Ct);
            Assert.Equal(EmailStatus.Queued, otherReset.Status);

            var sendingReset = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == sendingResetId, Ct);
            Assert.Equal(EmailStatus.Sending, sendingReset.Status);
            Assert.Equal(claimedUntil, sendingReset.ClaimedUntil);
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => seededIds.Contains(x.Id))
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.Status, EmailStatus.Expired)
                    .SetProperty(x => x.ClaimedUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.ContentSealed, (byte[]?)null), Ct);
        }
    }

    [Fact]
    public async Task Doi_mat_khau_that_bai_do_sai_mat_khau_cu_giu_nguyen_link_va_email_dat_lai()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        var token = await RequestAndDispatchResetAsync(user.Email, ip);
        using (var secondReq = await PostResetRequestAsync(ip, user.Email))
        {
            Assert.Equal(HttpStatusCode.Accepted, secondReq.StatusCode);
        }

        Guid queuedId;
        await using (var db = database.CreateContext())
        {
            queuedId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);
        }

        try
        {
            using (var failed = await PostChangeAsync(ip, session.AccessToken, WrongPassword, NewPassword))
            {
                var body = await ProblemAssert.IsAsync(failed, HttpStatusCode.BadRequest, "validation_failed");
                Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));
            }

            await using (var db = database.CreateContext())
            {
                var tokenRow = await db.OneTimeTokens.AsNoTracking()
                    .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(token), Ct);
                Assert.Equal(BaseTime.AddMinutes(30), tokenRow.ExpiresAt);
                Assert.Null(tokenRow.UsedAt);

                var outboxRow = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedId, Ct);
                Assert.Equal(EmailStatus.Queued, outboxRow.Status);
            }

            using (var checkOk = await GetResetLinkAsync(ip, token))
            {
                Assert.Equal(HttpStatusCode.OK, checkOk.StatusCode);
            }

            using (var completeOk = await PostResetCompleteAsync(ip, token, NewPassword))
            {
                Assert.Equal(HttpStatusCode.OK, completeOk.StatusCode);
            }
        }
        finally
        {
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => x.Id == queuedId && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    [Fact]
    public async Task Doi_mat_khau_that_bai_do_phien_bi_thu_hoi_giua_chung_rollback_giu_nguyen_link_va_email_dat_lai()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var browser1 = await LoginAndGetTokensAsync(ip, user.Email, OldPassword);

        var token = await RequestAndDispatchResetAsync(user.Email, ip);
        using (var secondReq = await PostResetRequestAsync(ip, user.Email))
        {
            Assert.Equal(HttpStatusCode.Accepted, secondReq.StatusCode);
        }

        Guid queuedId;
        await using (var db = database.CreateContext())
        {
            queuedId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);
        }

        using var blockingHibp = new BlockingHibpHandler();
        await using var customApi = CreateCustomHost(database.ApiConnectionString, hibpHandler: blockingHibp);
        try
        {
            using var changeClient = customApi.CreateBffClient(clientIp: ip);
            changeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
            var changeTask = changeClient.PostAsJsonAsync(
                "/api/auth/password/change",
                new { currentPassword = OldPassword, newPassword = NewPassword },
                Ct);

            try
            {
                await blockingHibp.Entered.WaitAsync(TimeSpan.FromSeconds(5), Ct);

                using var logoutClient = customApi.CreateBffClient(clientIp: ip);
                logoutClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
                using var logoutRes = await logoutClient.PostAsync("/api/auth/logout", null, Ct);
                Assert.Equal(HttpStatusCode.NoContent, logoutRes.StatusCode);

                blockingHibp.Release();
            }
            finally
            {
                blockingHibp.Release();
            }

            using (var changeRes = await changeTask)
            {
                await ProblemAssert.IsAsync(changeRes, HttpStatusCode.Unauthorized, "unauthenticated");
            }

            await using (var db = database.CreateContext())
            {
                var tokenRow = await db.OneTimeTokens.AsNoTracking()
                    .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(token), Ct);
                Assert.Equal(BaseTime.AddMinutes(30), tokenRow.ExpiresAt);
                Assert.Null(tokenRow.UsedAt);

                var outboxRow = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedId, Ct);
                Assert.Equal(EmailStatus.Queued, outboxRow.Status);
            }

            using (var checkOk = await GetResetLinkAsync(ip, token))
            {
                Assert.Equal(HttpStatusCode.OK, checkOk.StatusCode);
            }

            using (var completeOk = await PostResetCompleteAsync(ip, token, NewPassword))
            {
                Assert.Equal(HttpStatusCode.OK, completeOk.StatusCode);
            }
        }
        finally
        {
            blockingHibp.Release();
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => x.Id == queuedId && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    [Fact]
    public async Task Doi_mat_khau_va_hoan_tat_dat_lai_cung_luc_khong_deadlock_va_DB_nhat_quan()
    {
        var user = await SeedUserAsync(NewEmail(), OldPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        var browser1 = await LoginAndGetTokensAsync(ip1, user.Email, OldPassword);

        var token = await RequestAndDispatchResetAsync(user.Email, ip2);
        using (var secondReq = await PostResetRequestAsync(ip2, user.Email))
        {
            Assert.Equal(HttpStatusCode.Accepted, secondReq.StatusCode);
        }

        Guid queuedId;
        await using (var db = database.CreateContext())
        {
            queuedId = await db.EmailOutbox.AsNoTracking()
                .Where(x => x.UserId == user.Id && x.Kind == EmailKind.ResetPassword && x.Status == EmailStatus.Queued)
                .Select(x => x.Id)
                .SingleAsync(Ct);
        }

        const string changePwd = "ChangeRace@2026-Strong";
        const string resetPwd = "ResetRace@2026-Strong";
        var state = new RaceRendezvousState();
        var txInterceptor = new RaceTransactionInterceptor(state);
        var cmdInterceptor = new RaceCommandInterceptor(database.ApiConnectionString, state);
        await using var raceApi = CreateCustomHost(
            database.ApiConnectionString,
            extraInterceptors: [txInterceptor, cmdInterceptor]);

        using var changeClient = raceApi.CreateBffClient(clientIp: ip1);
        changeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browser1.AccessToken);
        using var resetClient = raceApi.CreateBffClient(clientIp: ip2);

        HttpResponseMessage? changeRes = null;
        HttpResponseMessage? resetRes = null;
        try
        {
            state.Armed = true;
            var changeTask = changeClient.PostAsJsonAsync(
                "/api/auth/password/change",
                new { currentPassword = OldPassword, newPassword = changePwd },
                Ct);
            var resetTask = resetClient.PostAsJsonAsync(
                "/api/auth/password-reset/complete",
                new { token, password = resetPwd },
                Ct);
            var responses = await Task.WhenAll(changeTask, resetTask);
            changeRes = responses[0];
            resetRes = responses[1];

            Assert.True(state.ObservedLockWait, "Interceptor phải quan sát được hai transaction tranh chấp khóa thật trên DB.");
            Assert.NotEqual(HttpStatusCode.InternalServerError, changeRes.StatusCode);
            Assert.NotEqual(HttpStatusCode.InternalServerError, resetRes.StatusCode);

            await using var db = database.CreateContext();
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            var hasher = new PasswordHasher<User>();
            var tokenRow = await db.OneTimeTokens.AsNoTracking()
                .SingleAsync(t => t.TokenHash == SignupCrypto.HashToken(token), Ct);
            var queuedRow = await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == queuedId, Ct);
            var activeSessions = await db.Sessions.AsNoTracking()
                .Where(s => s.UserId == user.Id && s.RevokedAt == null)
                .ToListAsync(Ct);

            Assert.Equal(EmailStatus.Expired, queuedRow.Status);
            Assert.Null(queuedRow.ContentSealed);
            Assert.Single(activeSessions);
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));

            if (changeRes.StatusCode == HttpStatusCode.NoContent)
            {
                await ProblemAssert.IsAsync(resetRes, HttpStatusCode.Gone, "link_expired");
                Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, changePwd));
                Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, resetPwd));
                Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, OldPassword));
                Assert.Null(tokenRow.UsedAt);
                Assert.True(tokenRow.ExpiresAt <= BaseTime);
                Assert.Equal(browser1.SessionId, activeSessions[0].Id);
            }
            else
            {
                Assert.Equal(HttpStatusCode.OK, resetRes.StatusCode);
                var body = await ProblemAssert.IsAsync(changeRes, HttpStatusCode.BadRequest, "validation_failed");
                Assert.True(body.GetProperty("errors").TryGetProperty("currentPassword", out _));
                Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, resetPwd));
                Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, changePwd));
                Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(updated, updated.PasswordHash!, OldPassword));
                Assert.NotNull(tokenRow.UsedAt);
                var oldSession = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == browser1.SessionId, Ct);
                Assert.NotNull(oldSession.RevokedAt);
                Assert.Equal(SessionRevokeReason.PasswordChanged, oldSession.RevokeReason);
                Assert.NotEqual(browser1.SessionId, activeSessions[0].Id);
            }
        }
        finally
        {
            state.Release();
            changeRes?.Dispose();
            resetRes?.Dispose();
            await using var db = database.CreateContext();
            await db.EmailOutbox
                .Where(x => x.Id == queuedId && x.Status == EmailStatus.Queued)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
        }
    }

    private async Task LockByWrongChangeAsync(string ip, string accessToken)
    {
        for (var i = 1; i <= LoginLockoutService.MaxFailedAttempts; i++)
        {
            using var fail = await PostChangeAsync(ip, accessToken, WrongPassword, NewPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    private async Task<HttpResponseMessage> PostChangeAsync(
        string ip, string accessToken, string? currentPassword, string? newPassword, string? acceptLanguage = null)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return await client.PostAsJsonAsync("/api/auth/password/change", new { currentPassword, newPassword }, Ct);
    }

    private async Task<HttpResponseMessage> PostReauthAsync(string ip, string accessToken, string password)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return await client.PostAsJsonAsync("/api/auth/reauthenticate", new { password }, Ct);
    }

    private async Task<HttpResponseMessage> PostLoginAsync(string ip, string email, string password)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/login", new { email, password, turnstileToken = "turnstile-ok" }, Ct);
    }

    private async Task<HttpResponseMessage> PostResetRequestAsync(string ip, string email)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/password-reset", new { email, turnstileToken = "turnstile-ok" }, Ct);
    }

    private async Task<HttpResponseMessage> GetResetLinkAsync(string ip, string token)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.GetAsync($"/api/auth/password-reset/links/{token}", Ct);
    }

    private async Task<HttpResponseMessage> PostResetCompleteAsync(string ip, string token, string password)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        return await client.PostAsJsonAsync("/api/auth/password-reset/complete", new { token, password }, Ct);
    }

    private async Task<string> RequestAndDispatchResetAsync(string email, string ip)
    {
        using var res = await PostResetRequestAsync(ip, email);
        Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
        Assert.Empty(await res.Content.ReadAsByteArrayAsync(Ct));

        var countBefore = host.Sender.Sent.Count;
        var dispatcher = host.Api.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchDueAsync(Ct);
        Assert.Equal(countBefore + 1, host.Sender.Sent.Count);

        var message = host.Sender.Sent[^1].Message;
        var textMatch = ResetLinkRegex().Match(message.Text);
        Assert.True(textMatch.Success, $"Không tìm thấy link đặt lại trong bản text: {message.Text}");
        var htmlMatch = ResetLinkRegex().Match(message.Html);
        Assert.True(htmlMatch.Success, $"Không tìm thấy link đặt lại trong bản HTML: {message.Html}");
        Assert.Equal(textMatch.Groups[1].Value, htmlMatch.Groups[1].Value);
        return textMatch.Groups[1].Value;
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

    private async Task<(Guid SessionId, string AccessToken, string RefreshToken)> RefreshAndGetTokensAsync(
        string ip, string refreshToken)
    {
        using var res = await PostRefreshAsync(ip, refreshToken);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        return (
            body.GetProperty("sessionId").GetGuid(),
            body.GetProperty("accessToken").GetString()!,
            body.GetProperty("refreshToken").GetString()!);
    }

    private static long ReadJwtAuthTime(string jwt)
    {
        var payload = jwt.Split('.')[1].Replace('-', '+').Replace('_', '/');
        payload = payload.PadRight(payload.Length + (4 - payload.Length % 4) % 4, '=');
        using var doc = JsonDocument.Parse(Convert.FromBase64String(payload));
        return doc.RootElement.GetProperty("auth_time").GetInt64();
    }

    private async Task<SessionTokens> CreateSessionForUserAsync(Guid userId, string ip)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        return await sessions.CreateAsync(userId, "TestAgent/1.0", IPAddress.Parse(ip), Ct);
    }

    private async Task<User> SeedUserAsync(
        string email, string password, UiLanguage language, AccountStatus status = AccountStatus.Active)
    {
        var hasher = new PasswordHasher<User>();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = BaseTime.AddDays(-1),
            DisplayName = "Lộc",
            SecurityStamp = SignupCrypto.GenerateSecurityStamp(),
            UiLanguage = language,
            UiTheme = UiTheme.System,
            AiEnabled = true,
            Status = status,
            DeletionDueAt = status == AccountStatus.PendingDeletion ? BaseTime.AddDays(7) : null,
            CreatedAt = BaseTime.AddDays(-1),
            UpdatedAt = BaseTime.AddDays(-1),
        };
        user.PasswordHash = hasher.HashPassword(user, password);

        await using var db = database.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private async Task<User> SeedUserWithoutPasswordAsync(string email, UiLanguage language)
    {
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = BaseTime.AddDays(-1),
            DisplayName = "Lộc",
            PasswordHash = null,
            SecurityStamp = SignupCrypto.GenerateSecurityStamp(),
            UiLanguage = language,
            UiTheme = UiTheme.System,
            AiEnabled = true,
            Status = AccountStatus.Active,
            CreatedAt = BaseTime.AddDays(-1),
            UpdatedAt = BaseTime.AddDays(-1),
        };

        await using var db = database.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private WebApplicationFactory<Program> CreateCustomHost(
        string connectionString,
        IInterceptor? interceptor = null,
        HttpMessageHandler? hibpHandler = null,
        IInterceptor[]? extraInterceptors = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", host.SigningKeyPem);
            builder.UseSetting("Auth:CodeHmacKey", host.HmacKey);
            builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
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
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(host.Clock);
                services.RemoveAll<ITurnstileVerifier>();
                services.AddSingleton<ITurnstileVerifier>(host.Turnstile);
                services.AddHttpClient<IPwnedPasswordChecker, HibpPasswordChecker>(
                        c => c.Timeout = HibpPasswordChecker.RequestTimeout)
                    .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(hibpHandler ?? host.Hibp));
                services.RemoveAll<IEmailSender>();
                services.AddSingleton<IEmailSender>(host.Sender);
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                if (interceptor is not null)
                {
                    services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
                }

                if (extraInterceptors is { Length: > 0 })
                {
                    services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(extraInterceptors));
                }
            });
        });

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(host.Logs.Lines, StringComparison.Ordinal, secrets);

    private static string NewEmail() => $"pwchg-{Guid.NewGuid():N}@learnops.test";

    public sealed class PasswordChangeHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public PasswordResetTests.ConfigurableTurnstile Turnstile { get; } = new();

        public PasswordResetTests.CountingHibpHandler Hibp { get; } = new();

        public SignupTests.RecordingEmailSender Sender { get; } = new();

        public LogCollector Logs { get; } = new();

        public string SigningKeyPem { get; } = ApiFactory.GenerateTestSigningKeyPem();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public SignupDatabase Db { get; private set; } = null!;

        public async ValueTask InitializeAsync()
        {
            Db = new SignupDatabase(database, await database.CreateSeparateDatabaseAsync());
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
                    services.RemoveAll<ITurnstileVerifier>();
                    services.AddSingleton<ITurnstileVerifier>(Turnstile);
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

    private sealed class BlockingHibpHandler : HttpMessageHandler
    {
        private readonly TaskCompletionSource _entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task Entered => _entered.Task;

        public void Release() => _release.TrySetResult();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            _entered.TrySetResult();
            await _release.Task.WaitAsync(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("", Encoding.UTF8, "text/plain"),
            };
        }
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

    private sealed class PasswordChangeLockWaitInterceptor(string connectionString) : DbCommandInterceptor
    {
        public bool Armed { get; set; }

        public bool ObservedLockWait { get; private set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            // Request 1 đã khóa dòng users bằng UPDATE; tạm dừng ở UPDATE sessions để chờ request 2 vào chờ khóa DB.
            if (Armed
                && command.CommandText.Contains("UPDATE sessions", StringComparison.OrdinalIgnoreCase)
                && !ObservedLockWait)
            {
                using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await using var conn = new NpgsqlConnection(connectionString);
                await conn.OpenAsync(deadline.Token);
                while (!deadline.IsCancellationRequested)
                {
                    await using var cmd = new NpgsqlCommand(
                        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%UPDATE users%')",
                        conn);
                    if (await cmd.ExecuteScalarAsync(deadline.Token) is true)
                    {
                        ObservedLockWait = true;
                        break;
                    }

                    await Task.Delay(10, deadline.Token);
                }
            }

            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class FailSessionRevokeInterceptor : DbCommandInterceptor
    {
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("UPDATE sessions", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Lỗi giả lập khi thu hồi phiên");
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class RaceRendezvousState
    {
        private int _startedCount;
        private int _waitStarted;

        public bool Armed { get; set; }

        public bool ObservedLockWait { get; set; }

        public ConcurrentDictionary<Guid, int> CompletedUpdates { get; } = new();

        public TaskCompletionSource BothTransactionsStarted { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public int IncrementStarted() => Interlocked.Increment(ref _startedCount);

        public bool TryClaimWaiter() => Interlocked.CompareExchange(ref _waitStarted, 1, 0) == 0;

        public void Release()
        {
            Armed = false;
            BothTransactionsStarted.TrySetResult();
        }
    }

    private sealed class RaceTransactionInterceptor(RaceRendezvousState state) : DbTransactionInterceptor
    {
        public override async ValueTask<DbTransaction> TransactionStartedAsync(
            DbConnection connection,
            TransactionEndEventData eventData,
            DbTransaction result,
            CancellationToken cancellationToken = default)
        {
            if (state.Armed)
            {
                if (state.IncrementStarted() >= 2)
                {
                    state.BothTransactionsStarted.TrySetResult();
                }
                else
                {
                    await state.BothTransactionsStarted.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
                }
            }

            return result;
        }
    }

    private sealed class RaceCommandInterceptor(string connectionString, RaceRendezvousState state) : DbCommandInterceptor
    {
        public override ValueTask<int> NonQueryExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            int result,
            CancellationToken cancellationToken = default)
        {
            if (state.Armed
                && (command.CommandText.Contains("UPDATE one_time_tokens", StringComparison.OrdinalIgnoreCase)
                    || command.CommandText.Contains("UPDATE users", StringComparison.OrdinalIgnoreCase)))
            {
                state.CompletedUpdates.AddOrUpdate(eventData.ConnectionId, 1, (_, c) => c + 1);
            }

            return base.NonQueryExecutedAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            await WaitForContentionIfFirstAsync(eventData.ConnectionId, cancellationToken);
            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            await WaitForContentionIfFirstAsync(eventData.ConnectionId, cancellationToken);
            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        private async Task WaitForContentionIfFirstAsync(Guid connectionId, CancellationToken cancellationToken)
        {
            if (!state.Armed
                || !state.CompletedUpdates.TryGetValue(connectionId, out var done)
                || done < 1
                || state.ObservedLockWait
                || !state.TryClaimWaiter())
            {
                return;
            }

            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            deadline.CancelAfter(TimeSpan.FromSeconds(5));
            await using var conn = new NpgsqlConnection(connectionString);
            await conn.OpenAsync(deadline.Token);
            while (!deadline.IsCancellationRequested)
            {
                await using var cmd = new NpgsqlCommand(
                    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND (query ILIKE '%one_time_tokens%' OR query ILIKE '%UPDATE users%'))",
                    conn);
                if (await cmd.ExecuteScalarAsync(deadline.Token) is true)
                {
                    state.ObservedLockWait = true;
                    break;
                }

                await Task.Delay(10, deadline.Token);
            }
        }
    }

    [GeneratedRegex(@"https://learnops\.test/reset-password\?token=(pr_[A-Za-z0-9_-]+)")]
    private static partial Regex ResetLinkRegex();
}
