using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Reauthentication;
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
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-12, BR-01, TC-60, TC-127, TC-149, NFR-07.
public sealed class ReauthenticationTests : IClassFixture<ReauthenticationTests.ReauthHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 22, 10, 0, 0, TimeSpan.Zero);
    private const string CurrentPassword = "Old@2026-Strong-Password";
    private const string WrongPassword = "Wrong@2026-Password";

    private readonly SignupDatabase database;
    private readonly ReauthHost host;

    public ReauthenticationTests(ReauthHost host)
    {
        database = host.Db;
        this.host = host;
        host.Clock.SetUtcNow(BaseTime);
        host.Turnstile.Reset();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Dung_mat_khau_tra_204_cap_nhat_auth_time_phien_hien_tai_khong_doi_phien_khac()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();

        var session1 = await LoginAndGetTokensAsync(ip1, user.Email, CurrentPassword);
        var session2 = await LoginAndGetTokensAsync(ip2, user.Email, CurrentPassword);

        // Làm mới trước khi quá hạn access token 5 phút; auth_time gốc vẫn giữ ở BaseTime.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(7));
        var refreshed1 = await RefreshAndGetTokensAsync(ip1, session1.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(11));

        int refreshTokenCountBefore;
        await using (var db = database.CreateContext())
        {
            refreshTokenCountBefore = await db.RefreshTokens.AsNoTracking()
                .CountAsync(t => t.SessionId == session1.SessionId, Ct);
        }

        using var res = await PostReauthAsync(ip1, refreshed1.AccessToken, CurrentPassword);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        Assert.Empty(await res.Content.ReadAsByteArrayAsync(Ct));

        await using (var db = database.CreateContext())
        {
            var s1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session1.SessionId, Ct);
            var s2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session2.SessionId, Ct);
            Assert.Equal(BaseTime.AddMinutes(11), s1.AuthTime);
            Assert.Equal(BaseTime, s2.AuthTime);
            Assert.Equal(refreshTokenCountBefore, await db.RefreshTokens.AsNoTracking()
                .CountAsync(t => t.SessionId == session1.SessionId, Ct));
        }

        AssertLogsDoNotContain(user.Email, CurrentPassword, session1.AccessToken, session1.RefreshToken, refreshed1.AccessToken, ip1, ip2);
    }

    [Fact]
    public async Task Sai_mat_khau_tra_401_invalid_credentials_va_tang_bo_dem_len_1()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        using var res = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
        await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "invalid_credentials");

        await using var db = database.CreateContext();
        var lockout = await db.LoginLockouts.AsNoTracking()
            .SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(1, lockout.FailedCount);
        Assert.Null(lockout.LockedUntil);
        AssertLogsDoNotContain(user.Email, WrongPassword, session.AccessToken, ip);
    }

    [Fact]
    public async Task Sai_lan_5_tra_401_va_khoa_15_phut_lan_6_go_dung_tra_423_retryAfterSeconds_900()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);
        var logsBefore = host.Logs.Lines.Count;

        for (var i = 1; i <= 4; i++)
        {
            using var res = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "invalid_credentials");

            await using var db = database.CreateContext();
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(i, row.FailedCount);
            Assert.Null(row.LockedUntil);
            Assert.DoesNotContain(host.Logs.Lines.Skip(logsBefore), line => line.Contains("khóa", StringComparison.OrdinalIgnoreCase));
        }

        // Lần 5: 401 và khóa 15 phút.
        using (var fifth = await PostReauthAsync(ip, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(fifth, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(LoginLockoutService.MaxFailedAttempts, row.FailedCount);
            Assert.Equal(BaseTime.AddMinutes(15), row.LockedUntil);
        }

        Assert.Contains(host.Logs.Lines.Skip(logsBefore), line => line.Contains("Tạm khóa", StringComparison.OrdinalIgnoreCase));

        // Lần 6 gõ đúng mật khẩu ngay lúc khóa -> 423 retryAfterSeconds = 900.
        var logsBeforeSixth = host.Logs.Lines.Count;
        using (var sixth = await PostReauthAsync(ip, session.AccessToken, CurrentPassword))
        {
            var body = await ProblemAssert.IsAsync(sixth, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        Assert.Contains(host.Logs.Lines.Skip(logsBeforeSixth), line => line.Contains("đang tạm khóa", StringComparison.OrdinalIgnoreCase));

        // Biên t - 1s (14:59): vẫn bị khóa, retryAfterSeconds = 1.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        var sAt4 = await RefreshAndGetTokensAsync(ip, session.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(8));
        var sAt8 = await RefreshAndGetTokensAsync(ip, sAt4.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(12));
        var sAt12 = await RefreshAndGetTokensAsync(ip, sAt8.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(14).AddSeconds(59));

        using (var justBefore = await PostReauthAsync(ip, sAt12.AccessToken, CurrentPassword))
        {
            var body = await ProblemAssert.IsAsync(justBefore, HttpStatusCode.Locked, "locked");
            Assert.Equal(1, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        AssertLogsDoNotContain(user.Email, CurrentPassword, WrongPassword, ip);
    }

    [Fact]
    public async Task Bo_dem_chung_sai_3_lan_dang_nhap_va_2_lan_xac_thuc_lai_khoa_ca_dang_nhap()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        // 3 lần sai ở đăng nhập.
        for (var i = 1; i <= 3; i++)
        {
            using var loginFail = await PostLoginAsync(ip, user.Email, WrongPassword);
            await ProblemAssert.IsAsync(loginFail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // Lần 4 (tức lần 1 ở xác thực lại): chưa khóa.
        using (var reauthFail1 = await PostReauthAsync(ip, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(reauthFail1, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(4, row.FailedCount);
            Assert.Null(row.LockedUntil);
        }

        // Lần 5 (tức lần 2 ở xác thực lại): khóa 15 phút.
        using (var reauthFail2 = await PostReauthAsync(ip, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(reauthFail2, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // Đăng nhập đúng từ IP đó bị 423.
        using (var loginBlocked = await PostLoginAsync(ip, user.Email, CurrentPassword))
        {
            var body = await ProblemAssert.IsAsync(loginBlocked, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }
    }

    [Fact]
    public async Task Bon_lan_sai_roi_go_dung_tra_204_reset_bo_dem_sai_tiep_khong_khoa()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        for (var i = 1; i <= 4; i++)
        {
            using var fail = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        using (var ok = await PostReauthAsync(ip, session.AccessToken, CurrentPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email && x.Ip == ip, Ct));
        }

        // Sai tiếp 1 lần sau khi reset -> bộ đếm là 1, không khóa.
        using (var failAfterReset = await PostReauthAsync(ip, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(failAfterReset, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(1, row.FailedCount);
            Assert.Null(row.LockedUntil);
        }
    }

    [Fact]
    public async Task TC149d_Het_khoa_dung_15_00_va_15_01_sai_1_lan_khong_khoa_lai_roi_go_dung_204()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // Làm mới token để JWT còn sống tới mốc 15:01.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(4));
        var sAt4 = await RefreshAndGetTokensAsync(ip, session.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(8));
        var sAt8 = await RefreshAndGetTokensAsync(ip, sAt4.RefreshToken);
        host.Clock.SetUtcNow(BaseTime.AddMinutes(12));
        var sAt12 = await RefreshAndGetTokensAsync(ip, sAt8.RefreshToken);

        // t - 1s (14:59): còn khóa.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(14).AddSeconds(59));
        using (var before = await PostReauthAsync(ip, sAt12.AccessToken, CurrentPassword))
        {
            var body = await ProblemAssert.IsAsync(before, HttpStatusCode.Locked, "locked");
            Assert.Equal(1, body.GetProperty("retryAfterSeconds").GetInt32());
        }

        // Đúng t (15:00): hết khóa, sai 1 lần không khóa lại.
        host.Clock.SetUtcNow(BaseTime.AddMinutes(15));
        using (var failAtExact = await PostReauthAsync(ip, sAt12.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(failAtExact, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(1, row.FailedCount);
            Assert.Null(row.LockedUntil);
        }

        using (var okAtExact = await PostReauthAsync(ip, sAt12.AccessToken, CurrentPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, okAtExact.StatusCode);
        }

        // Khóa lại lần 2 để kiểm biên t + 1s (15:01).
        var lockStart = BaseTime.AddMinutes(15);
        for (var i = 1; i <= 5; i++)
        {
            using var fail = await PostReauthAsync(ip, sAt12.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        host.Clock.SetUtcNow(lockStart.AddMinutes(4));
        var r4 = await RefreshAndGetTokensAsync(ip, sAt12.RefreshToken);
        host.Clock.SetUtcNow(lockStart.AddMinutes(8));
        var r8 = await RefreshAndGetTokensAsync(ip, r4.RefreshToken);
        host.Clock.SetUtcNow(lockStart.AddMinutes(12));
        var r12 = await RefreshAndGetTokensAsync(ip, r8.RefreshToken);
        host.Clock.SetUtcNow(lockStart.AddMinutes(15).AddSeconds(1));

        using (var okAfter = await PostReauthAsync(ip, r12.AccessToken, CurrentPassword))
        {
            Assert.Equal(HttpStatusCode.NoContent, okAfter.StatusCode);
        }
    }

    [Fact]
    public async Task Thieu_password_hoac_qua_128_ky_tu_tra_400_validation_failed()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        foreach (var bad in new string?[] { null, "", new string('a', 129) })
        {
            using var res = await PostReauthAsync(ip, session.AccessToken, bad);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("password", out _));
        }

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
    }

    [Fact]
    public async Task Bien_do_dai_mat_khau_xac_thuc_lai_128_ky_tu_di_tiep_401_va_129_ky_tu_tra_400_khong_tang_bo_dem()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);
        var tooLong = new string('a', SignupPolicy.MaxPasswordLength + 1);
        var atLimit = new string('a', SignupPolicy.MaxPasswordLength);

        using (var over = await PostReauthAsync(ip, session.AccessToken, tooLong))
        {
            var body = await ProblemAssert.IsAsync(over, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("password").EnumerateArray().Select(e => e.GetString()).ToArray();
            Assert.Contains("Mật khẩu tối đa 128 ký tự.", messages);
        }

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email && x.Ip == ip, Ct));
        }

        using (var exact = await PostReauthAsync(ip, session.AccessToken, atLimit))
        {
            await ProblemAssert.IsAsync(exact, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(1, row.FailedCount);
            Assert.Null(row.LockedUntil);
        }

        // Gửi lại 129 ký tự sau khi đã có dòng lockout: vẫn 400 và bộ đếm giữ nguyên 1.
        using (var overAgain = await PostReauthAsync(ip, session.AccessToken, tooLong))
        {
            var body = await ProblemAssert.IsAsync(overAgain, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("password").EnumerateArray().Select(e => e.GetString()).ToArray();
            Assert.Contains("Mật khẩu tối đa 128 ký tự.", messages);
        }

        await using (var db = database.CreateContext())
        {
            var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
            Assert.Equal(1, row.FailedCount);
            Assert.Null(row.LockedUntil);
        }
    }

    [Fact]
    public async Task Phien_da_thu_hoi_hoac_thieu_token_tra_401_unauthenticated()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        using (var noAuth = host.Api.CreateBffClient(clientIp: ip))
        {
            using var res = await noAuth.PostAsJsonAsync("/api/auth/reauthenticate", new { password = CurrentPassword }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        using (var logoutClient = host.Api.CreateBffClient(clientIp: ip))
        {
            logoutClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            using var logout = await logoutClient.PostAsync("/api/auth/logout", null, Ct);
            Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        }

        using (var afterLogout = await PostReauthAsync(ip, session.AccessToken, CurrentPassword))
        {
            await ProblemAssert.IsAsync(afterLogout, HttpStatusCode.Unauthorized, "unauthenticated");
        }
    }

    [Fact]
    public async Task Tai_khoan_khong_co_password_hash_tra_401_va_tang_bo_dem()
    {
        var user = await SeedUserWithoutPasswordAsync(NewEmail(), UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var tokens = await CreateSessionForUserAsync(user.Id, ip);

        using var res = await PostReauthAsync(ip, tokens.AccessToken, CurrentPassword);
        await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "invalid_credentials");

        await using var db = database.CreateContext();
        var row = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(1, row.FailedCount);
    }

    [Fact]
    public async Task Chuan_hoa_IPv4_va_IPv4_mapped_IPv6_chung_bo_dem_khoa()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var mappedIp = $"::ffff:{ip}";
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        // 3 lần sai qua IPv4.
        for (var i = 1; i <= 3; i++)
        {
            using var res = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // 1 lần sai qua IPv4-mapped IPv6 HTTP.
        using (var mappedFail = await PostReauthAsync(mappedIp, session.AccessToken, WrongPassword))
        {
            await ProblemAssert.IsAsync(mappedFail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        // 1 lần sai gọi trực tiếp ReauthenticationService với IPv4-mapped IPv6 -> tổng 5, khóa.
        using (var scope = host.Api.Services.CreateScope())
        {
            var service = scope.ServiceProvider.GetRequiredService<ReauthenticationService>();
            var direct = await service.ReauthenticateAsync(user.Id, session.SessionId, WrongPassword, IPAddress.Parse(mappedIp), Ct);
            Assert.Equal(ReauthenticateFailureKind.InvalidCredentials, direct.Failure);
        }

        using (var blocked = await PostReauthAsync(ip, session.AccessToken, CurrentPassword))
        {
            var body = await ProblemAssert.IsAsync(blocked, HttpStatusCode.Locked, "locked");
            Assert.Equal(900, body.GetProperty("retryAfterSeconds").GetInt32());
        }
    }

    [Fact]
    public async Task Loi_khi_xoa_bo_dem_rollback_auth_time_va_giu_bo_dem()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        // Ghi 2 lần sai trước.
        for (var i = 1; i <= 2; i++)
        {
            using var fail = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        await using (var failingApi = CreateCustomHost(database.ApiConnectionString, new FailLockoutDeleteInterceptor()))
        {
            using var client = failingApi.CreateBffClient(clientIp: ip);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            using var res = await client.PostAsJsonAsync("/api/auth/reauthenticate", new { password = CurrentPassword }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
        }

        await using var db = database.CreateContext();
        var row = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session.SessionId, Ct);
        Assert.Equal(BaseTime, row.AuthTime);
        var lockout = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(2, lockout.FailedCount);
    }

    [Fact]
    public async Task Tai_khoan_PendingDeletion_van_xac_thuc_lai_duoc_204()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi, AccountStatus.PendingDeletion);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using var res = await PostReauthAsync(ip, session.AccessToken, CurrentPassword);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        await using var db = database.CreateContext();
        var row = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session.SessionId, Ct);
        Assert.Equal(BaseTime.AddMinutes(2), row.AuthTime);
    }

    [Fact]
    public async Task Phien_hop_le_nhung_user_khong_con_tra_401_unauthenticated()
    {
        // Đổi nhánh user is null trong ReauthenticationService.ReauthenticateAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        var interceptor = new DeleteUserBeforeLookupInterceptor(database.ApiConnectionString, user.Id);
        await using (var customApi = CreateCustomHost(database.ApiConnectionString, interceptor))
        {
            using var client = customApi.CreateBffClient(clientIp: ip);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            using var res = await client.PostAsJsonAsync("/api/auth/reauthenticate", new { password = CurrentPassword }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        Assert.True(interceptor.WasTriggered, "Interceptor phải xóa user trước khi ReauthenticationService đọc users.");

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.Users.AsNoTracking().CountAsync(u => u.Id == user.Id, Ct));
        Assert.Equal(0, await db.Sessions.AsNoTracking().CountAsync(s => s.Id == session.SessionId, Ct));
        Assert.Equal(0, await db.LoginLockouts.AsNoTracking().CountAsync(x => x.Email == user.Email, Ct));
    }

    [Fact]
    public async Task Phien_bi_thu_hoi_giua_luc_xac_thuc_lai_tra_401_auth_time_va_bo_dem_khong_doi()
    {
        // Đổi nhánh updated == 0 trong ReauthenticationService.ReauthenticateAsync thì đỏ.
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var ip = TestIpGenerator.NextIpv4();
        var session = await LoginAndGetTokensAsync(ip, user.Email, CurrentPassword);

        // Ghi trước 2 lần sai để khẳng định transaction rollback không làm mất bộ đếm khóa.
        for (var i = 1; i <= 2; i++)
        {
            using var fail = await PostReauthAsync(ip, session.AccessToken, WrongPassword);
            await ProblemAssert.IsAsync(fail, HttpStatusCode.Unauthorized, "invalid_credentials");
        }

        var revokedAt = BaseTime.AddMinutes(3);
        host.Clock.SetUtcNow(revokedAt);
        var interceptor = new RevokeSessionBeforeAuthTimeUpdateInterceptor(database.ApiConnectionString, session.SessionId, revokedAt);
        await using (var customApi = CreateCustomHost(database.ApiConnectionString, interceptor))
        {
            using var client = customApi.CreateBffClient(clientIp: ip);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            using var res = await client.PostAsJsonAsync("/api/auth/reauthenticate", new { password = CurrentPassword }, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        Assert.True(interceptor.WasTriggered, "Interceptor phải thu hồi phiên trước khi cập nhật auth_time.");

        await using var db = database.CreateContext();
        var row = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session.SessionId, Ct);
        Assert.Equal(BaseTime, row.AuthTime);
        Assert.Equal(revokedAt, row.RevokedAt);
        var lockout = await db.LoginLockouts.AsNoTracking().SingleAsync(x => x.Email == user.Email && x.Ip == ip, Ct);
        Assert.Equal(2, lockout.FailedCount);
    }

    [Fact]
    public async Task Thieu_IP_tra_500_internal_error_khi_xac_thuc_lai()
    {
        var user = await SeedUserAsync(NewEmail(), CurrentPassword, UiLanguage.Vi);
        var session = await LoginAndGetTokensAsync(TestIpGenerator.NextIpv4(), user.Email, CurrentPassword);

        using var client = host.Api.CreateBffClient(clientIp: null);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        using var res = await client.PostAsJsonAsync("/api/auth/reauthenticate", new { password = CurrentPassword }, Ct);
        await ProblemAssert.IsAsync(res, HttpStatusCode.InternalServerError, "internal_error");
    }

    private async Task<HttpResponseMessage> PostReauthAsync(string ip, string accessToken, string? password)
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

    private async Task<(Guid SessionId, string AccessToken, string RefreshToken)> LoginAndGetTokensAsync(
        string ip, string email, string password)
    {
        using var res = await PostLoginAsync(ip, email, password);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct);
        return (
            body.GetProperty("sessionId").GetGuid(),
            body.GetProperty("accessToken").GetString()!,
            body.GetProperty("refreshToken").GetString()!);
    }

    private async Task<(Guid SessionId, string AccessToken, string RefreshToken)> RefreshAndGetTokensAsync(
        string ip, string refreshToken)
    {
        using var client = host.Api.CreateBffClient(clientIp: ip);
        using var res = await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken }, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct);
        return (
            body.GetProperty("sessionId").GetGuid(),
            body.GetProperty("accessToken").GetString()!,
            body.GetProperty("refreshToken").GetString()!);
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

    private WebApplicationFactory<Program> CreateCustomHost(string connectionString, IInterceptor interceptor) =>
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
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
            });
        });

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(host.Logs.Lines, StringComparison.Ordinal, secrets);

    private static string NewEmail() => $"reauth-{Guid.NewGuid():N}@learnops.test";

    public sealed class ReauthHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public PasswordResetTests.ConfigurableTurnstile Turnstile { get; } = new();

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

    private sealed class DeleteUserBeforeLookupInterceptor(string connectionString, Guid userId) : DbCommandInterceptor
    {
        private int _triggered;

        public bool WasTriggered => Volatile.Read(ref _triggered) == 1;

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            var normalized = command.CommandText.Replace("\"", string.Empty, StringComparison.Ordinal);
            if (normalized.Contains("FROM users", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _triggered, 1, 0) == 0)
            {
                await using var conn = new NpgsqlConnection(connectionString);
                await conn.OpenAsync(cancellationToken);
                await using var cmd = new NpgsqlCommand("DELETE FROM users WHERE id = @id", conn);
                cmd.Parameters.AddWithValue("id", userId);
                await cmd.ExecuteNonQueryAsync(cancellationToken);
            }

            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class RevokeSessionBeforeAuthTimeUpdateInterceptor(
        string connectionString, Guid sessionId, DateTimeOffset revokedAt) : DbCommandInterceptor
    {
        private int _triggered;

        public bool WasTriggered => Volatile.Read(ref _triggered) == 1;

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            var normalized = command.CommandText.Replace("\"", string.Empty, StringComparison.Ordinal);
            if (normalized.Contains("UPDATE sessions", StringComparison.OrdinalIgnoreCase)
                && normalized.Contains("auth_time", StringComparison.OrdinalIgnoreCase)
                && Interlocked.CompareExchange(ref _triggered, 1, 0) == 0)
            {
                await using var conn = new NpgsqlConnection(connectionString);
                await conn.OpenAsync(cancellationToken);
                await using var cmd = new NpgsqlCommand(
                    "UPDATE sessions SET revoked_at = @at, revoke_reason = 'logout' WHERE id = @id",
                    conn);
                cmd.Parameters.AddWithValue("at", revokedAt);
                cmd.Parameters.AddWithValue("id", sessionId);
                await cmd.ExecuteNonQueryAsync(cancellationToken);
            }

            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class FailLockoutDeleteInterceptor : DbCommandInterceptor
    {
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("DELETE FROM login_lockouts", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Lỗi giả lập khi xóa bộ đếm khóa");
            }

            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }
}
