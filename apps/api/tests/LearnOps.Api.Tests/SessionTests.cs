using System.Buffers.Text;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-12, BR-16..18, BR-40, NFR-02, TC-56, TC-58, TC-59, TC-112, TC-153 b, TC-241.
public sealed class SessionTests(DatabaseFixture database) : IAsyncLifetime
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(BaseTime);
    private readonly LogCollector _logs = new();
    private readonly ECDsa _signingKey = ECDsa.Create(ECCurve.NamedCurves.nistP256);
    private readonly OneShotCommandInterceptor _commandInterceptor = new();
    private WebApplicationFactory<Program> _api = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync()
    {
        var pem = _signingKey.ExportPkcs8PrivateKeyPem();
        _api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", pem);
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
            builder.ConfigureLogging(logging => logging.AddProvider(_logs));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(_clock);
                services.Remove(services.Single(service => service.ImplementationType == typeof(EmailWorker)));
                services.AddSingleton<IStartupFilter, WhoAmIPipeline>();
            });
            builder.ConfigureTestServices(services =>
                services.AddDbContext<LearnOpsDbContext>(options => options.AddInterceptors(_commandInterceptor)));
        });

        _api.CreateClient().Dispose();
        return ValueTask.CompletedTask;
    }

    public async ValueTask DisposeAsync()
    {
        await _api.DisposeAsync();
        _signingKey.Dispose();
    }

    [Fact]
    public async Task Tao_phien_roi_goi_whoami_bang_access_token_tra_200_dung_user_id()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id, "LearnOpsBrowser/1.0", IPAddress.Parse("203.0.113.10"));

        Assert.StartsWith("rt_", tokens.RefreshToken, StringComparison.Ordinal);
        Assert.Equal(BaseTime.AddMinutes(5), tokens.AccessTokenExpiresAt);
        Assert.Equal(BaseTime.AddDays(7), tokens.RefreshTokenExpiresAt);

        var jwt = new JsonWebTokenHandler().ReadJsonWebToken(tokens.AccessToken);
        Assert.Equal("ES256", jwt.Alg);
        Assert.Equal(JwtOptions.Issuer, jwt.Issuer);
        Assert.Contains(JwtOptions.Audience, jwt.Audiences);
        Assert.Equal(user.Id.ToString(), jwt.Subject);
        Assert.Equal(tokens.SessionId.ToString(), jwt.GetClaim("sid").Value);
        Assert.Equal(BaseTime.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture), jwt.GetClaim("auth_time").Value);
        Assert.Equal(BaseTime.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture), jwt.GetClaim("iat").Value);
        Assert.Equal(BaseTime.AddMinutes(5).ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture), jwt.GetClaim("exp").Value);

        await using (var db = database.CreateContext())
        {
            var expectedHash = SHA256.HashData(Encoding.UTF8.GetBytes(tokens.RefreshToken));
            var stored = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == tokens.SessionId, Ct);
            Assert.Equal(expectedHash, stored.TokenHash);
        }

        using var client = CreateBffClient(tokens.AccessToken);
        using var response = await client.GetAsync("/test/whoami", Ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal(user.Id.ToString(), body.GetProperty("userId").GetString());
        AssertLogsDoNotContain(tokens.AccessToken, tokens.RefreshToken);
    }

    [Fact]
    public async Task Khong_co_token_sai_chu_ky_alg_none_va_het_han_5m31s_deu_tra_401()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        using var noToken = CreateBffClient();
        await ProblemAssert.IsAsync(await noToken.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");

        var wrongSig = SignJwtWithOtherKey(user.Id, tokens.SessionId, BaseTime, BaseTime.AddMinutes(5));
        using var wrongSigClient = CreateBffClient(wrongSig);
        await ProblemAssert.IsAsync(await wrongSigClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");

        var algNone = BuildUnsignedAlgNoneJwt(user.Id, tokens.SessionId, BaseTime, BaseTime.AddMinutes(5));
        using var algNoneClient = CreateBffClient(algNone);
        await ProblemAssert.IsAsync(await algNoneClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");

        // Còn hạn với ClockSkew 30 giây tại 5 phút 29 giây.
        _clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(29));
        using var stillValid = CreateBffClient(tokens.AccessToken);
        Assert.Equal(HttpStatusCode.OK, (await stillValid.GetAsync("/test/whoami", Ct)).StatusCode);

        // Hết hạn tại 5 phút 31 giây.
        _clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(31));
        using var expired = CreateBffClient(tokens.AccessToken);
        await ProblemAssert.IsAsync(await expired.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        AssertLogsDoNotContain(tokens.AccessToken, tokens.RefreshToken, wrongSig, algNone);
    }

    [Fact]
    public async Task TC56_Dang_xuat_thu_hoi_phien_va_tu_choi_access_token_cu()
    {
        // Đổi && thành || trong điều kiện lọc sessionId/userId/UsedAt của SessionService.LogoutAsync thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var a1 = await CreateSessionAsync(userA.Id);
        var a2 = await CreateSessionAsync(userA.Id);
        var b1 = await CreateSessionAsync(userB.Id);

        // Làm mới A1 ở +1 phút để A1 có 1 token cũ đã dùng (used_at = +1m) và 1 token hiện tại chưa dùng.
        var rotatedAt = BaseTime.AddMinutes(1);
        _clock.SetUtcNow(rotatedAt);
        using var bff = CreateBffClient();
        var a1Current = await RefreshOkAsync(bff, a1.RefreshToken);
        var r1OldHash = SHA256.HashData(Encoding.UTF8.GetBytes(a1.RefreshToken));
        var r1CurrentHash = SHA256.HashData(Encoding.UTF8.GetBytes(a1Current.RefreshToken));

        // User B gửi JWT có sub = B, sid = A1 để đăng xuất: không được thu hồi A1, không được động tới B1 hay token của A1.
        _clock.SetUtcNow(BaseTime.AddMinutes(2));
        var crossUserJwt = SignJwt(_signingKey, userB.Id, a1.SessionId, BaseTime, BaseTime.AddMinutes(7));
        using (var crossClient = CreateBffClient(crossUserJwt))
        {
            Assert.Equal(HttpStatusCode.NoContent, (await crossClient.PostAsync("/api/auth/logout", null, Ct)).StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var a1AfterCross = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == a1.SessionId, Ct);
            var b1AfterCross = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == b1.SessionId, Ct);
            Assert.Null(a1AfterCross.RevokedAt);
            Assert.Null(b1AfterCross.RevokedAt);

            var a1OldAfterCross = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r1OldHash, Ct);
            var a1CurrAfterCross = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r1CurrentHash, Ct);
            var b1TokenAfterCross = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == b1.SessionId, Ct);
            Assert.Equal(rotatedAt, a1OldAfterCross.UsedAt);
            Assert.Null(a1CurrAfterCross.UsedAt);
            Assert.Null(b1TokenAfterCross.UsedAt);
        }

        var logoutAt = BaseTime.AddMinutes(3);
        _clock.SetUtcNow(logoutAt);
        using var client = CreateBffClient(a1Current.AccessToken);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/auth/logout", null, Ct)).StatusCode);

        await ProblemAssert.IsAsync(await client.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        using (var a2Client = CreateBffClient(a2.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await a2Client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        using (var b1Client = CreateBffClient(b1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await b1Client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await using var verifyDb = database.CreateContext();
        var sessionA1 = await verifyDb.Sessions.AsNoTracking().SingleAsync(s => s.Id == a1.SessionId, Ct);
        Assert.Equal(logoutAt, sessionA1.RevokedAt);
        Assert.Equal(SessionRevokeReason.Logout, sessionA1.RevokeReason);

        var sessionA2 = await verifyDb.Sessions.AsNoTracking().SingleAsync(s => s.Id == a2.SessionId, Ct);
        Assert.Null(sessionA2.RevokedAt);
        Assert.Null(sessionA2.RevokeReason);

        var sessionB1 = await verifyDb.Sessions.AsNoTracking().SingleAsync(s => s.Id == b1.SessionId, Ct);
        Assert.Null(sessionB1.RevokedAt);
        Assert.Null(sessionB1.RevokeReason);

        var a1OldToken = await verifyDb.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r1OldHash, Ct);
        var a1CurrentToken = await verifyDb.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r1CurrentHash, Ct);
        var a2Token = await verifyDb.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == a2.SessionId, Ct);
        var b1Token = await verifyDb.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == b1.SessionId, Ct);
        Assert.Equal(rotatedAt, a1OldToken.UsedAt);
        Assert.Equal(logoutAt, a1CurrentToken.UsedAt);
        Assert.Null(a2Token.UsedAt);
        Assert.Null(b1Token.UsedAt);
        AssertLogsDoNotContain(
            a1.AccessToken,
            a1.RefreshToken,
            a1Current.AccessToken,
            a1Current.RefreshToken,
            a2.AccessToken,
            a2.RefreshToken,
            b1.AccessToken,
            b1.RefreshToken,
            crossUserJwt);
    }

    [Fact]
    public async Task Dang_xuat_2_lan_voi_cung_access_token_deu_tra_204()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        using var client = CreateBffClient(tokens.AccessToken);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/auth/logout", null, Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/auth/logout", null, Ct)).StatusCode);
    }

    [Fact]
    public async Task Dang_xuat_voi_access_token_het_han_5m31s_tra_401()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        _clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(31));
        using var client = CreateBffClient(tokens.AccessToken);
        await ProblemAssert.IsAsync(await client.PostAsync("/api/auth/logout", null, Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    [Fact]
    public async Task Dang_xuat_roi_dung_refresh_token_tra_401_expired_va_khong_gui_email()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        using var authClient = CreateBffClient(tokens.AccessToken);
        Assert.Equal(HttpStatusCode.NoContent, (await authClient.PostAsync("/api/auth/logout", null, Ct)).StatusCode);

        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, tokens.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id, Ct));
        AssertLogsDoNotContain(tokens.AccessToken, tokens.RefreshToken);
    }

    [Fact]
    public async Task Phien_bi_thu_hoi_truc_tiep_khong_dung_refresh_tokens_tra_401_expired_va_khong_gui_email()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        await using (var db = database.CreateContext())
        {
            await db.Sessions
                .Where(s => s.Id == tokens.SessionId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.RevokedAt, BaseTime.AddMinutes(1))
                    .SetProperty(x => x.RevokeReason, SessionRevokeReason.PasswordChanged), Ct);
        }

        _clock.SetUtcNow(BaseTime.AddMinutes(2));
        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, tokens.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id && x.Kind == EmailKind.TokenReuseAlert, Ct));
        }

        AssertLogsDoNotContain(tokens.AccessToken, tokens.RefreshToken);
    }

    [Fact]
    public async Task TC58_va_TC153b_Lam_moi_xoay_vong_va_phat_hien_dung_lai_R1_chi_gui_1_email()
    {
        // Đổi điều kiện cập nhật refresh_tokens trong SessionService.RevokeForReuseInTransactionAsync thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "Firefox/134.0");
        var a2Pair = await CreateSessionAsync(user.Id, "Chrome/A2");
        var bPair = await CreateSessionAsync(userB.Id, "Safari/B1");
        var r1 = r1Pair.RefreshToken;
        var r1Hash = SHA256.HashData(Encoding.UTF8.GetBytes(r1));

        // Advance 2 phút để chắc auth_time giữ nguyên mốc đăng nhập ban đầu, không bị đẩy thành hiện tại.
        var rotatedAt = BaseTime.AddMinutes(2);
        _clock.SetUtcNow(rotatedAt);
        using var bff = CreateBffClient();
        using var firstRefresh = await PostRefreshAsync(bff, r1);
        Assert.Equal(HttpStatusCode.OK, firstRefresh.StatusCode);
        var r2Pair = (await firstRefresh.Content.ReadFromJsonAsync<SessionTokens>(Ct))!;
        var r2Hash = SHA256.HashData(Encoding.UTF8.GetBytes(r2Pair.RefreshToken));
        Assert.Equal(r1Pair.SessionId, r2Pair.SessionId);
        Assert.NotEqual(r1, r2Pair.RefreshToken);

        var r2Jwt = new JsonWebTokenHandler().ReadJsonWebToken(r2Pair.AccessToken);
        Assert.Equal(BaseTime.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture), r2Jwt.GetClaim("auth_time").Value);

        // TC-58: Gửi lại R1 -> 401 reused, R2 cũng hết hiệu lực, đúng 1 email TokenReuseAlert.
        var reusedAt = BaseTime.AddMinutes(3);
        _clock.SetUtcNow(reusedAt);
        var reused = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("reused", reused.GetProperty("reason").GetString());

        var r2AfterReuse = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r2Pair.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", r2AfterReuse.GetProperty("reason").GetString());

        // TC-153 b: Gửi lại R1 sau khi phiên đã thu hồi -> 401 expired, vẫn đúng 1 email.
        var r1Again = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", r1Again.GetProperty("reason").GetString());

        using (var a2Client = CreateBffClient(a2Pair.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await a2Client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        using (var bClient = CreateBffClient(bPair.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await bClient.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == r1Pair.SessionId, Ct);
        Assert.Equal(SessionRevokeReason.TokenReuse, session.RevokeReason);
        Assert.Equal(reusedAt, session.RevokedAt);

        var r1Row = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r1Hash, Ct);
        var r2Row = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == r2Hash, Ct);
        Assert.Equal(rotatedAt, r1Row.UsedAt);
        Assert.Equal(reusedAt, r2Row.UsedAt);

        var a2Session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == a2Pair.SessionId, Ct);
        var bSession = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == bPair.SessionId, Ct);
        Assert.Null(a2Session.RevokedAt);
        Assert.Null(a2Session.RevokeReason);
        Assert.Null(bSession.RevokedAt);
        Assert.Null(bSession.RevokeReason);

        var a2Token = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == a2Pair.SessionId, Ct);
        var bToken = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == bPair.SessionId, Ct);
        Assert.Null(a2Token.UsedAt);
        Assert.Null(bToken.UsedAt);

        var emails = await db.EmailOutbox.AsNoTracking().Where(x => x.UserId == user.Id).ToListAsync(Ct);
        var alert = Assert.Single(emails);
        Assert.Equal(EmailKind.TokenReuseAlert, alert.Kind);
        var payload = JsonSerializer.Deserialize<TokenReuseAlertPayload>(alert.Payload!, JsonSerializerOptions.Web)!;
        Assert.Equal("Firefox/134.0", payload.Device);
        Assert.Equal(reusedAt, payload.At);
        Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.UserId == userB.Id, Ct));
        AssertLogsDoNotContain(
            r1,
            r2Pair.RefreshToken,
            r1Pair.AccessToken,
            r2Pair.AccessToken,
            a2Pair.AccessToken,
            a2Pair.RefreshToken,
            bPair.AccessToken,
            bPair.RefreshToken);
        await ExpireQueuedOutboxForUserAsync(user.Id);
    }

    [Fact]
    public async Task Hai_request_lam_moi_cung_R1_song_song_chi_dung_1_lan_200_va_1_lan_401_reused()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "ConcurrentBrowser");

        using var bff1 = CreateBffClient();
        using var bff2 = CreateBffClient();
        var responses = await Task.WhenAll(
            PostRefreshAsync(bff1, r1Pair.RefreshToken),
            PostRefreshAsync(bff2, r1Pair.RefreshToken));

        var okCount = responses.Count(r => r.StatusCode == HttpStatusCode.OK);
        var failed = responses.Where(r => r.StatusCode != HttpStatusCode.OK).ToList();
        Assert.Equal(1, okCount);
        var reusedResponse = Assert.Single(failed);
        var body = await ProblemAssert.IsAsync(reusedResponse, HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("reused", body.GetProperty("reason").GetString());

        await using var db = database.CreateContext();
        Assert.Equal(1, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id && x.Kind == EmailKind.TokenReuseAlert, Ct));
        AssertLogsDoNotContain(r1Pair.RefreshToken, r1Pair.AccessToken);
        await ExpireQueuedOutboxForUserAsync(user.Id);
    }

    [Fact]
    public async Task Tranh_chap_token_bi_danh_dau_used_truoc_UPDATE_tra_401_reused_va_gui_1_email()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "RaceUsedBrowser");

        // Giữ mốc < 5 phút để UPDATE last_seen_at không khớp dòng nào và không giữ khóa sessions.
        var at = BaseTime.AddMinutes(1);
        _clock.SetUtcNow(at);
        _commandInterceptor.Arm(
            sql => IsUpdateOn(sql, "refresh_tokens", "used_at"),
            async ct =>
            {
                await using var otherDb = database.CreateContext();
                await otherDb.RefreshTokens
                    .Where(t => t.SessionId == r1Pair.SessionId && t.UsedAt == null)
                    .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, at), ct);
            });

        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1Pair.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("reused", body.GetProperty("reason").GetString());
        Assert.True(_commandInterceptor.WasTriggered);

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == r1Pair.SessionId, Ct);
        Assert.NotNull(session.RevokedAt);
        Assert.Equal(SessionRevokeReason.TokenReuse, session.RevokeReason);
        Assert.Equal(1, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id && x.Kind == EmailKind.TokenReuseAlert, Ct));
        AssertLogsDoNotContain(r1Pair.RefreshToken, r1Pair.AccessToken);
        await ExpireQueuedOutboxForUserAsync(user.Id);
    }

    [Fact]
    public async Task Tranh_chap_phien_bi_thu_hoi_truoc_UPDATE_danh_dau_token_tra_401_expired_khong_tao_token_moi()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "RaceRevokedBrowser");

        // Giữ mốc < 5 phút để không chạy UPDATE last_seen_at; phiên bị thu hồi xen trước khi RefreshAsync
        // lấy khóa FOR NO KEY UPDATE trên dòng sessions -> rollback và trả 401 expired, không tạo token mới.
        var at = BaseTime.AddMinutes(1);
        _clock.SetUtcNow(at);
        _commandInterceptor.Arm(
            sql => IsForNoKeyUpdateOnSessions(sql),
            async ct =>
            {
                await using var otherDb = database.CreateContext();
                await otherDb.Sessions
                    .Where(s => s.Id == r1Pair.SessionId)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(x => x.RevokedAt, at)
                        .SetProperty(x => x.RevokeReason, SessionRevokeReason.PasswordChanged), ct);
            });

        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1Pair.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());
        Assert.True(_commandInterceptor.WasTriggered);

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id, Ct));
        var tokens = await db.RefreshTokens.AsNoTracking().Where(t => t.SessionId == r1Pair.SessionId).ToListAsync(Ct);
        var onlyToken = Assert.Single(tokens);
        Assert.Null(onlyToken.ReplacedById);
        Assert.Null(onlyToken.UsedAt);
        AssertLogsDoNotContain(r1Pair.RefreshToken, r1Pair.AccessToken);
    }

    [Fact]
    public async Task Tranh_chap_phien_da_thu_hoi_truoc_UPDATE_reuse_tra_401_expired_va_khong_gui_email_moi()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "RaceReuseRevokedBrowser");

        _clock.SetUtcNow(BaseTime.AddMinutes(1));
        using var bff = CreateBffClient();
        var r2Pair = await RefreshOkAsync(bff, r1Pair.RefreshToken);

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id, Ct));
        }

        var at = BaseTime.AddMinutes(2);
        _clock.SetUtcNow(at);
        _commandInterceptor.Arm(
            sql => IsUpdateOn(sql, "sessions", "revoked_at"),
            async ct =>
            {
                await using var otherDb = database.CreateContext();
                await otherDb.Sessions
                    .Where(s => s.Id == r1Pair.SessionId && s.RevokedAt == null)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(x => x.RevokedAt, at)
                        .SetProperty(x => x.RevokeReason, SessionRevokeReason.TokenReuse), ct);
            });

        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1Pair.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());
        Assert.True(_commandInterceptor.WasTriggered);

        await using (var db = database.CreateContext())
        {
            Assert.Equal(0, await db.EmailOutbox.CountAsync(x => x.UserId == user.Id, Ct));
        }

        AssertLogsDoNotContain(r1Pair.RefreshToken, r2Pair.RefreshToken, r1Pair.AccessToken, r2Pair.AccessToken);
    }

    [Fact]
    public async Task Tranh_chap_logout_truoc_INSERT_refresh_token_khong_de_sot_token_used_at_null()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "RaceLogoutInsertBrowser");

        // Giữ mốc < 5 phút để nếu bỏ câu khóa FOR NO KEY UPDATE thì UPDATE last_seen_at (0 dòng) sẽ không khóa sessions.
        var at = BaseTime.AddMinutes(1);
        _clock.SetUtcNow(at);

        var logoutAppName = $"learnops-logout-race-{Guid.NewGuid():N}";
        var logoutConnStr = new NpgsqlConnectionStringBuilder(database.ApiConnectionString)
        {
            ApplicationName = logoutAppName,
            Pooling = false,
        }.ConnectionString;

        Task? logoutTask = null;
        var sawLockWait = false;

        _commandInterceptor.Arm(
            sql => IsInsertInto(sql, "refresh_tokens"),
            async ct =>
            {
                // Khởi chạy (không await) LogoutAsync trên kết nối riêng rồi chờ pg_stat_activity báo đang chờ Lock.
                logoutTask = Task.Run(async () =>
                {
                    await using var logoutDb = DatabaseFixture.CreateContext(logoutConnStr);
                    var logoutService = new SessionService(
                        logoutDb,
                        _api.Services.GetRequiredService<AccessTokenIssuer>(),
                        new RejectEmailOutbox(),
                        _clock);
                    await logoutService.LogoutAsync(user.Id, r1Pair.SessionId, ct);
                }, ct);

                sawLockWait = await WaitForLockWaitAsync(database.ApiConnectionString, logoutAppName, logoutTask, ct);
            });

        HttpResponseMessage? refreshResponse = null;
        try
        {
            using var bff = CreateBffClient();
            refreshResponse = await PostRefreshAsync(bff, r1Pair.RefreshToken);
        }
        finally
        {
            if (logoutTask is not null)
            {
                await logoutTask;
            }
        }

        using (refreshResponse)
        {
            Assert.True(_commandInterceptor.WasTriggered);
            Assert.True(sawLockWait, "Không quan sát được kết nối logout bị chặn (wait_event_type = 'Lock') trong pg_stat_activity.");
            Assert.Equal(HttpStatusCode.OK, refreshResponse.StatusCode);
        }

        await using var db = database.CreateContext();
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == r1Pair.SessionId, Ct);
        Assert.NotNull(session.RevokedAt);
        Assert.Equal(SessionRevokeReason.Logout, session.RevokeReason);

        var tokens = await db.RefreshTokens.AsNoTracking().Where(t => t.SessionId == r1Pair.SessionId).ToListAsync(Ct);
        Assert.NotEmpty(tokens);
        Assert.All(tokens, t => Assert.NotNull(t.UsedAt));
        AssertLogsDoNotContain(r1Pair.RefreshToken, r1Pair.AccessToken);
    }

    [Theory]
    [InlineData("rt_khong-ton-tai-trong-db")]
    [InlineData("")]
    [InlineData("khong-co-tien-to")]
    [InlineData(null)]
    public async Task Refresh_token_khong_co_hoac_sai_dinh_dang_tra_401_expired(string? token)
    {
        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, token), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task TC59a_Khong_dung_7_ngay_1_phut_bi_tu_choi_ca_refresh_lan_access_token_con_han()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        var later = BaseTime.AddDays(7).AddMinutes(1);
        _clock.SetUtcNow(later);

        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, tokens.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());

        // Giả lập access token có exp còn hạn lúc 7 ngày 1 phút trước, nhưng phiên đã quá 7 ngày không dùng.
        var stillUnexpiredJwt = SignJwt(_signingKey, user.Id, tokens.SessionId, BaseTime, later.AddMinutes(5));
        using var authClient = CreateBffClient(stillUnexpiredJwt);
        await ProblemAssert.IsAsync(await authClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    [Fact]
    public async Task TC59b_va_TC59c_Ngay_89_lam_moi_duoc_khong_vuot_90_ngay_va_ngay_90_cong_1_phut_bi_tu_choi()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var current = await CreateSessionAsync(user.Id);
        var absoluteExpires = BaseTime.AddDays(90);

        using var bff = CreateBffClient();
        // Dùng đều đặn mỗi 5 ngày đến ngày 89.
        for (var day = 5; day <= 85; day += 5)
        {
            _clock.SetUtcNow(BaseTime.AddDays(day));
            current = await RefreshOkAsync(bff, current.RefreshToken);
        }

        // TC-59 c: Ngày 89 vẫn làm mới được, hạn refresh token không vượt mốc 90 ngày.
        _clock.SetUtcNow(BaseTime.AddDays(89));
        current = await RefreshOkAsync(bff, current.RefreshToken);
        Assert.Equal(absoluteExpires, current.RefreshTokenExpiresAt);

        // TC-59 b: Ngày 90 + 1 phút bị từ chối cả refresh lẫn whoami (dù JWT còn hạn).
        var pastAbsolute = absoluteExpires.AddMinutes(1);
        _clock.SetUtcNow(pastAbsolute);
        var expiredRefresh = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, current.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", expiredRefresh.GetProperty("reason").GetString());

        var stillUnexpiredJwt = SignJwt(_signingKey, user.Id, current.SessionId, BaseTime, pastAbsolute.AddMinutes(5));
        using var authClient = CreateBffClient(stillUnexpiredJwt);
        await ProblemAssert.IsAsync(await authClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
    }

    [Fact]
    public async Task TC112_Last_seen_at_chi_cap_nhat_khi_cach_lan_truoc_it_nhat_5_phut()
    {
        // Đổi && thành || hoặc < / <= hoặc + / - trong cập nhật last_seen_at ở SessionService.cs và SessionAuthentication.cs thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var a1 = await CreateSessionAsync(userA.Id);
        var a2 = await CreateSessionAsync(userA.Id);
        var revokedA = await CreateSessionAsync(userA.Id);
        var b1 = await CreateSessionAsync(userB.Id);

        using (var revokeClient = CreateBffClient(revokedA.AccessToken))
        {
            Assert.Equal(HttpStatusCode.NoContent, (await revokeClient.PostAsync("/api/auth/logout", null, Ct)).StatusCode);
        }

        // 10:02: chưa đủ 5 phút -> vẫn 10:00.
        _clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var client = CreateBffClient(a1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, BaseTime);

        // 10:04:59 (t - 1s trước mốc 5 phút): vẫn giữ 10:00.
        _clock.SetUtcNow(BaseTime.AddMinutes(4).AddSeconds(59));
        using (var client = CreateBffClient(a1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, BaseTime);

        // 10:05:00 (đúng mốc 5 phút): chỉ A1 cập nhật thành 10:05:00; A2, B1 và phiên đã thu hồi giữ nguyên 10:00.
        var at1005 = BaseTime.AddMinutes(5);
        _clock.SetUtcNow(at1005);
        var jwtAt1005 = SignJwt(_signingKey, userA.Id, a1.SessionId, BaseTime, at1005.AddMinutes(5));
        using (var client = CreateBffClient(jwtAt1005))
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1005);

        // 10:06: mới cách lần trước 1 phút -> giữ nguyên 10:05.
        var at1006 = BaseTime.AddMinutes(6);
        _clock.SetUtcNow(at1006);
        var freshJwt = SignJwt(_signingKey, userA.Id, a1.SessionId, BaseTime, at1006.AddMinutes(5));
        using (var client = CreateBffClient(freshJwt))
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1005);

        // 10:11:00 (hơn 5 phút sau 10:05): gọi API bằng A1 -> chỉ A1 đổi sang 10:11:00.
        var at1011 = BaseTime.AddMinutes(11);
        _clock.SetUtcNow(at1011);
        var jwtAt1011 = SignJwt(_signingKey, userA.Id, a1.SessionId, BaseTime, at1011.AddMinutes(5));
        using (var client = CreateBffClient(jwtAt1011))
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1011);

        // Nhánh refresh A1:
        using var bff = CreateBffClient();

        // 10:15:59 (4p59s sau 10:11): chưa đủ 5 phút -> A1 giữ 10:11.
        _clock.SetUtcNow(at1011.AddMinutes(4).AddSeconds(59));
        var a1Ref1 = await RefreshOkAsync(bff, a1.RefreshToken);
        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1011);

        // 10:16:00 (đúng 5 phút sau 10:11): chỉ A1 đổi sang 10:16:00.
        var at1016 = at1011.AddMinutes(5);
        _clock.SetUtcNow(at1016);
        var a1Ref2 = await RefreshOkAsync(bff, a1Ref1.RefreshToken);
        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1016);

        // 10:22:00 (6 phút sau 10:16): chỉ A1 đổi sang 10:22:00.
        var at1022 = at1016.AddMinutes(6);
        _clock.SetUtcNow(at1022);
        await RefreshOkAsync(bff, a1Ref2.RefreshToken);
        await AssertLastSeenAsync(a1.SessionId, a2.SessionId, b1.SessionId, revokedA.SessionId, at1022);
    }

    private async Task AssertLastSeenAsync(
        Guid a1Id, Guid a2Id, Guid b1Id, Guid revokedAId, DateTimeOffset expectedA1)
    {
        await using var db = database.CreateContext();
        var rows = await db.Sessions.AsNoTracking()
            .Where(s => s.Id == a1Id || s.Id == a2Id || s.Id == b1Id || s.Id == revokedAId)
            .ToDictionaryAsync(s => s.Id, Ct);

        Assert.Equal(expectedA1, rows[a1Id].LastSeenAt);
        Assert.Equal(BaseTime, rows[a2Id].LastSeenAt);
        Assert.Equal(BaseTime, rows[b1Id].LastSeenAt);
        Assert.Equal(BaseTime, rows[revokedAId].LastSeenAt);
        Assert.Equal(BaseTime, rows[revokedAId].RevokedAt);
    }

    [Fact]
    public async Task Refresh_token_qua_han_khi_phien_van_song_tra_401_expired_va_khong_cap_token_moi()
    {
        // Đổi kiểm tra row.ExpiresAt <= now trong SessionService.RefreshAsync thành < hoặc bỏ kiểm thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user1 = await database.AddUserAsync(Ct);
        var session1 = await CreateSessionAsync(user1.Id);
        var user2 = await database.AddUserAsync(Ct);
        var session2 = await CreateSessionAsync(user2.Id);

        // Ngày 6: gọi /test/whoami để dời LastSeenAt tới ngày 6, giữ phiên sống qua ngày 7.
        var day6 = BaseTime.AddDays(6);
        _clock.SetUtcNow(day6);
        using (var c1 = CreateBffClient(SignJwt(_signingKey, user1.Id, session1.SessionId, BaseTime, day6.AddMinutes(5))))
        {
            Assert.Equal(HttpStatusCode.OK, (await c1.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        using (var c2 = CreateBffClient(SignJwt(_signingKey, user2.Id, session2.SessionId, BaseTime, day6.AddMinutes(5))))
        {
            Assert.Equal(HttpStatusCode.OK, (await c2.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        await using (var db = database.CreateContext())
        {
            var s1 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session1.SessionId, Ct);
            var s2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session2.SessionId, Ct);
            Assert.Equal(day6, s1.LastSeenAt);
            Assert.Equal(day6, s2.LastSeenAt);
        }

        using var bff = CreateBffClient();

        // t - 1s (ngày 7 trừ 1 giây): refresh token còn hạn -> 200 OK.
        _clock.SetUtcNow(BaseTime.AddDays(7).AddSeconds(-1));
        var refreshed1 = await RefreshOkAsync(bff, session1.RefreshToken);
        Assert.NotEqual(session1.RefreshToken, refreshed1.RefreshToken);

        // Đúng mốc t (ngày 7): phiên vẫn sống nhưng refresh token hết hạn -> 401 expired.
        _clock.SetUtcNow(BaseTime.AddDays(7));
        var atExact = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, session2.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", atExact.GetProperty("reason").GetString());

        // Mốc t + 1 phút (ngày 7 + 1 phút): vẫn 401 expired.
        _clock.SetUtcNow(BaseTime.AddDays(7).AddMinutes(1));
        var afterExpiry = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, session2.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", afterExpiry.GetProperty("reason").GetString());

        await using (var db = database.CreateContext())
        {
            var s2 = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == session2.SessionId, Ct);
            Assert.Null(s2.RevokedAt);

            var tokens = await db.RefreshTokens.AsNoTracking().Where(t => t.SessionId == session2.SessionId).ToListAsync(Ct);
            var only = Assert.Single(tokens);
            Assert.Null(only.UsedAt);
            Assert.Null(only.ReplacedById);
            Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.UserId == user2.Id, Ct));
        }
    }

    [Fact]
    public async Task Tranh_chap_phien_thu_hoi_sau_khoa_FOR_NO_KEY_UPDATE_tra_401_expired_va_khong_cap_token_moi()
    {
        // Đổi nhánh sessionRevoked sau marked == 0 trong SessionService.RefreshAsync thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var r1Pair = await CreateSessionAsync(user.Id, "RaceRevokedAfterLock");

        var at = BaseTime.AddMinutes(1);
        _clock.SetUtcNow(at);
        _commandInterceptor.Arm(
            sql => IsUpdateOn(sql, "refresh_tokens", "used_at"),
            async (command, ct) =>
            {
                // Chạy trên cùng connection/transaction để không deadlock với FOR NO KEY UPDATE vừa lấy
                // và ép câu UPDATE refresh_tokens thật trả 0 dòng, đi đúng nhánh sessionRevoked.
                await using var cmd = command.Connection!.CreateCommand();
                cmd.Transaction = command.Transaction;
                cmd.CommandText = "UPDATE sessions SET revoked_at = @at, revoke_reason = 'password_changed' WHERE id = @id";
                var atParam = cmd.CreateParameter();
                atParam.ParameterName = "at";
                atParam.Value = at;
                cmd.Parameters.Add(atParam);
                var idParam = cmd.CreateParameter();
                idParam.ParameterName = "id";
                idParam.Value = r1Pair.SessionId;
                cmd.Parameters.Add(idParam);
                await cmd.ExecuteNonQueryAsync(ct);
            });

        using var bff = CreateBffClient();
        var body = await ProblemAssert.IsAsync(await PostRefreshAsync(bff, r1Pair.RefreshToken), HttpStatusCode.Unauthorized, "unauthenticated");
        Assert.Equal("expired", body.GetProperty("reason").GetString());
        Assert.True(_commandInterceptor.WasTriggered);

        await using var db = database.CreateContext();
        Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.UserId == user.Id && x.Kind == EmailKind.TokenReuseAlert, Ct));
        var tokens = await db.RefreshTokens.AsNoTracking().Where(t => t.SessionId == r1Pair.SessionId).ToListAsync(Ct);
        var onlyToken = Assert.Single(tokens);
        Assert.Null(onlyToken.UsedAt);
        Assert.Null(onlyToken.ReplacedById);

        // Transaction phải rollback thay vì commit nên cập nhật revoked_at bên trong transaction bị hủy bỏ.
        var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == r1Pair.SessionId, Ct);
        Assert.Null(session.RevokedAt);
        AssertLogsDoNotContain(r1Pair.RefreshToken, r1Pair.AccessToken);
    }

    [Fact]
    public async Task JWT_ky_dung_khoa_nhung_thieu_exp_sai_nbf_thieu_claim_hoac_dung_moc_exp_tra_401()
    {
        // Đổi ValidateLifetime hoặc TryGetIds trong SessionAuthentication thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var otherUser = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);
        var nowUnix = BaseTime.ToUnixTimeSeconds();
        var expUnix = BaseTime.AddMinutes(5).ToUnixTimeSeconds();

        // Đối chứng hợp lệ: ký đúng khóa, đủ claim, nbf = now -> 200 OK.
        var validJwt = SignCustomJwt(_signingKey, new Dictionary<string, object>
        {
            ["sub"] = user.Id.ToString(),
            ["sid"] = tokens.SessionId.ToString(),
            ["auth_time"] = nowUnix,
            ["iat"] = nowUnix,
            ["nbf"] = nowUnix,
            ["exp"] = expUnix,
        });
        using (var okClient = CreateBffClient(validJwt))
        {
            using var okRes = await okClient.GetAsync("/test/whoami", Ct);
            Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
            var body = await okRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(user.Id.ToString(), body.GetProperty("userId").GetString());
        }

        // Thiếu exp -> 401.
        var missingExp = SignCustomJwt(_signingKey, new Dictionary<string, object>
        {
            ["sub"] = user.Id.ToString(),
            ["sid"] = tokens.SessionId.ToString(),
            ["auth_time"] = nowUnix,
            ["iat"] = nowUnix,
            ["nbf"] = nowUnix,
        });
        using (var client = CreateBffClient(missingExp))
        {
            await ProblemAssert.IsAsync(await client.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }

        // Mốc exp == now - skew (skew = 30s): ở 5m29s còn 200, ở đúng 5m30s trả 401.
        _clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(29));
        using (var stillValid = CreateBffClient(validJwt))
        {
            Assert.Equal(HttpStatusCode.OK, (await stillValid.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        _clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(30));
        using (var exactExpired = CreateBffClient(validJwt))
        {
            await ProblemAssert.IsAsync(await exactExpired.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }

        // Đặt lại now = BaseTime, kiểm nbf biên +30s (200) và +31s (401).
        _clock.SetUtcNow(BaseTime);
        var nbfAtSkew = SignCustomJwt(_signingKey, new Dictionary<string, object>
        {
            ["sub"] = user.Id.ToString(),
            ["sid"] = tokens.SessionId.ToString(),
            ["auth_time"] = nowUnix,
            ["iat"] = nowUnix,
            ["nbf"] = BaseTime.AddSeconds(30).ToUnixTimeSeconds(),
            ["exp"] = expUnix,
        });
        using (var nbfOk = CreateBffClient(nbfAtSkew))
        {
            Assert.Equal(HttpStatusCode.OK, (await nbfOk.GetAsync("/test/whoami", Ct)).StatusCode);
        }

        var nbfTooFuture = SignCustomJwt(_signingKey, new Dictionary<string, object>
        {
            ["sub"] = user.Id.ToString(),
            ["sid"] = tokens.SessionId.ToString(),
            ["auth_time"] = nowUnix,
            ["iat"] = nowUnix,
            ["nbf"] = BaseTime.AddSeconds(31).ToUnixTimeSeconds(),
            ["exp"] = expUnix,
        });
        using (var nbfFail = CreateBffClient(nbfTooFuture))
        {
            await ProblemAssert.IsAsync(await nbfFail.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }

        // Thiếu hoặc sai định dạng sub/sid và sub không khớp chủ phiên -> 401.
        Dictionary<string, object>[] badClaimSets =
        [
            new() { ["sid"] = tokens.SessionId.ToString(), ["auth_time"] = nowUnix, ["iat"] = nowUnix, ["exp"] = expUnix },
            new() { ["sub"] = "khong-phai-guid", ["sid"] = tokens.SessionId.ToString(), ["auth_time"] = nowUnix, ["iat"] = nowUnix, ["exp"] = expUnix },
            new() { ["sub"] = user.Id.ToString(), ["auth_time"] = nowUnix, ["iat"] = nowUnix, ["exp"] = expUnix },
            new() { ["sub"] = user.Id.ToString(), ["sid"] = "khong-phai-guid", ["auth_time"] = nowUnix, ["iat"] = nowUnix, ["exp"] = expUnix },
            new() { ["sub"] = otherUser.Id.ToString(), ["sid"] = tokens.SessionId.ToString(), ["auth_time"] = nowUnix, ["iat"] = nowUnix, ["exp"] = expUnix },
        ];

        foreach (var claims in badClaimSets)
        {
            var badJwt = SignCustomJwt(_signingKey, claims);
            using var client = CreateBffClient(badJwt);
            await ProblemAssert.IsAsync(await client.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }
    }

    [Fact]
    public async Task JWT_sai_issuer_tra_401_va_dung_issuer_tra_200()
    {
        // Đổi ValidateIssuer = false trong SessionAuthentication thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        var validJwt = SignJwt(
            _signingKey,
            user.Id,
            tokens.SessionId,
            BaseTime,
            BaseTime.AddMinutes(5),
            issuer: JwtOptions.Issuer,
            audience: JwtOptions.Audience);
        using (var okClient = CreateBffClient(validJwt))
        {
            using var okRes = await okClient.GetAsync("/test/whoami", Ct);
            Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
            var body = await okRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(user.Id.ToString(), body.GetProperty("userId").GetString());
        }

        var wrongIssuerJwt = SignJwt(
            _signingKey,
            user.Id,
            tokens.SessionId,
            BaseTime,
            BaseTime.AddMinutes(5),
            issuer: "other-issuer");
        using (var badClient = CreateBffClient(wrongIssuerJwt))
        {
            await ProblemAssert.IsAsync(await badClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }

        AssertLogsDoNotContain(validJwt, wrongIssuerJwt, tokens.AccessToken, tokens.RefreshToken);
    }

    [Fact]
    public async Task JWT_sai_audience_tra_401_va_dung_audience_tra_200()
    {
        // Đổi ValidateAudience = false trong SessionAuthentication thì đỏ.
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);

        var validJwt = SignJwt(
            _signingKey,
            user.Id,
            tokens.SessionId,
            BaseTime,
            BaseTime.AddMinutes(5),
            issuer: JwtOptions.Issuer,
            audience: JwtOptions.Audience);
        using (var okClient = CreateBffClient(validJwt))
        {
            using var okRes = await okClient.GetAsync("/test/whoami", Ct);
            Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
            var body = await okRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(user.Id.ToString(), body.GetProperty("userId").GetString());
        }

        var wrongAudienceJwt = SignJwt(
            _signingKey,
            user.Id,
            tokens.SessionId,
            BaseTime,
            BaseTime.AddMinutes(5),
            audience: "other-audience");
        using (var badClient = CreateBffClient(wrongAudienceJwt))
        {
            await ProblemAssert.IsAsync(await badClient.GetAsync("/test/whoami", Ct), HttpStatusCode.Unauthorized, "unauthenticated");
        }

        AssertLogsDoNotContain(validJwt, wrongAudienceJwt, tokens.AccessToken, tokens.RefreshToken);
    }

    [Fact]
    public async Task TC241a_Lam_moi_phien_60_lan_phut_moi_IP_lan_61_tra_429_IP_khac_binh_thuong()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var otherSession = await CreateSessionAsync(user.Id);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        using var client1 = _api.CreateBffClient(clientIp: ip1);
        using var client2 = _api.CreateBffClient(clientIp: ip2);

        for (var i = 1; i <= 60; i++)
        {
            using var res = await PostRefreshAsync(client1, "rt_khong-ton-tai");
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }

        using var limited = await PostRefreshAsync(client1, "rt_khong-ton-tai");
        var body = await ProblemAssert.IsAsync(limited, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(limited.Headers.Contains("Retry-After"));
        Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() >= 1);

        var otherRefreshed = await RefreshOkAsync(client2, otherSession.RefreshToken);
        Assert.Equal(otherSession.SessionId, otherRefreshed.SessionId);
        Assert.NotEqual(otherSession.RefreshToken, otherRefreshed.RefreshToken);
    }

    [Fact]
    public async Task TC241b_Lam_moi_phien_bi_429_khong_thu_hoi_phien_token_cu_van_doi_duoc_tu_IP_khac()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id);
        var ip1 = TestIpGenerator.NextIpv4();
        var ip2 = TestIpGenerator.NextIpv4();
        using var client1 = _api.CreateBffClient(clientIp: ip1);
        using var client2 = _api.CreateBffClient(clientIp: ip2);

        for (var i = 1; i <= 60; i++)
        {
            using var res = await PostRefreshAsync(client1, "rt_khong-ton-tai");
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }

        using var limited = await PostRefreshAsync(client1, tokens.RefreshToken);
        var body = await ProblemAssert.IsAsync(limited, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(limited.Headers.Contains("Retry-After"));
        Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() >= 1);

        await using (var db = database.CreateContext())
        {
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == tokens.SessionId, Ct);
            Assert.Null(session.RevokedAt);
            Assert.Null(session.RevokeReason);

            var onlyToken = await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.SessionId == tokens.SessionId, Ct);
            Assert.Null(onlyToken.UsedAt);
            Assert.Null(onlyToken.ReplacedById);

            Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.UserId == user.Id, Ct));
        }

        var refreshed = await RefreshOkAsync(client2, tokens.RefreshToken);
        Assert.Equal(tokens.SessionId, refreshed.SessionId);
        Assert.NotEqual(tokens.RefreshToken, refreshed.RefreshToken);

        await using (var db = database.CreateContext())
        {
            var session = await db.Sessions.AsNoTracking().SingleAsync(s => s.Id == tokens.SessionId, Ct);
            Assert.Null(session.RevokedAt);
            Assert.Equal(0, await db.EmailOutbox.AsNoTracking().CountAsync(x => x.UserId == user.Id, Ct));
        }

        AssertLogsDoNotContain(tokens.AccessToken, tokens.RefreshToken, refreshed.AccessToken, refreshed.RefreshToken);
    }

    [Fact]
    public void Thieu_hoac_sai_Auth_JwtSigningKey_thi_khong_khoi_dong_va_khong_lo_gia_tri()
    {
        var missing = Assert.Throws<OptionsValidationException>(() => ValidateSigningKey(null));
        Assert.Contains(JwtOptions.SigningKeyEnvName, missing.Message, StringComparison.Ordinal);
        Assert.Contains("Thiếu biến môi trường", missing.Message, StringComparison.Ordinal);

        const string garbage = "SECRET-KHONG-DUOC-IN-RA-LOG-12345";
        var invalid = Assert.Throws<OptionsValidationException>(() => ValidateSigningKey(garbage));
        Assert.Contains(JwtOptions.SigningKeyEnvName, invalid.Message, StringComparison.Ordinal);
        Assert.Contains("không đúng định dạng khóa riêng PEM", invalid.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(garbage, invalid.Message, StringComparison.Ordinal);

        using var p384 = ECDsa.Create(ECCurve.NamedCurves.nistP384);
        var p384Pem = p384.ExportPkcs8PrivateKeyPem();
        var wrongCurve = Assert.Throws<OptionsValidationException>(() => ValidateSigningKey(p384Pem));
        Assert.Contains(JwtOptions.SigningKeyEnvName, wrongCurve.Message, StringComparison.Ordinal);
        Assert.Contains("ECDSA P-256", wrongCurve.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(p384Pem[..40], wrongCurve.Message, StringComparison.Ordinal);

        using var p256PublicOnly = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p256PublicPem = p256PublicOnly.ExportSubjectPublicKeyInfoPem();
        var publicOnly = Assert.Throws<OptionsValidationException>(() => ValidateSigningKey(p256PublicPem));
        Assert.Contains(JwtOptions.SigningKeyEnvName, publicOnly.Message, StringComparison.Ordinal);
        Assert.Contains("không đúng định dạng khóa riêng PEM", publicOnly.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(p256PublicPem[..40], publicOnly.Message, StringComparison.Ordinal);
    }

    private static void ValidateSigningKey(string? pem)
    {
        var configuration = new ConfigurationManager();
        if (pem is not null)
        {
            configuration[JwtOptions.SigningKeyName] = pem;
        }

        var services = new ServiceCollection();
        services.AddSingleton(TimeProvider.System);
        services.AddSessionAuth(configuration);
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();
    }

    private async Task<SessionTokens> CreateSessionAsync(Guid userId, string? userAgent = null, IPAddress? ip = null)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        var service = scope.ServiceProvider.GetRequiredService<SessionService>();
        return await service.CreateAsync(userId, userAgent, ip, Ct);
    }

    [Fact]
    public async Task BR40_lam_moi_phien_thieu_IP_thi_tu_choi_va_token_cu_van_dung_duoc()
    {
        _clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        var tokens = await CreateSessionAsync(user.Id, "LearnOpsBrowser/1.0", IPAddress.Parse("203.0.113.10"));

        using (var noIp = _api.CreateClient())
        {
            noIp.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
            using var refused = await PostRefreshAsync(noIp, tokens.RefreshToken);
            await ProblemAssert.IsAsync(refused, HttpStatusCode.InternalServerError, "internal_error");
        }

        using var client = CreateBffClient();
        await RefreshOkAsync(client, tokens.RefreshToken);
    }

    private async Task ExpireQueuedOutboxForUserAsync(Guid userId)
    {
        // Đánh dấu Expired để test khác dùng chung DB không gửi nhầm cảnh báo TokenReuseAlert của test này.
        await using var db = database.CreateContext();
        await db.EmailOutbox
            .Where(x => x.UserId == userId && x.Status == EmailStatus.Queued)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, EmailStatus.Expired), Ct);
    }

    private HttpClient CreateBffClient(string? accessToken = null)
    {
        var client = _api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, "203.0.113.7");
        if (accessToken is not null)
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        }

        return client;
    }

    private static Task<HttpResponseMessage> PostRefreshAsync(HttpClient client, string? refreshToken) =>
        client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken }, Ct);

    private static async Task<SessionTokens> RefreshOkAsync(HttpClient client, string refreshToken)
    {
        using var response = await PostRefreshAsync(client, refreshToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SessionTokens>(Ct))!;
    }

    private void AssertLogsDoNotContain(params string[] secrets) =>
        LogCollector.AssertDoesNotContain(_logs.Lines.ToList(), StringComparison.Ordinal, secrets);

    private static string SignJwtWithOtherKey(Guid userId, Guid sessionId, DateTimeOffset authTime, DateTimeOffset expiresAt)
    {
        using var other = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        return SignJwt(other, userId, sessionId, authTime, expiresAt);
    }

    private static string SignJwt(
        ECDsa ecdsa,
        Guid userId,
        Guid sessionId,
        DateTimeOffset authTime,
        DateTimeOffset expiresAt,
        string issuer = JwtOptions.Issuer,
        string audience = JwtOptions.Audience) =>
        SignCustomJwt(
            ecdsa,
            new Dictionary<string, object>
            {
                ["sub"] = userId.ToString(),
                ["sid"] = sessionId.ToString(),
                ["auth_time"] = authTime.ToUnixTimeSeconds(),
                ["iat"] = authTime.ToUnixTimeSeconds(),
                ["exp"] = expiresAt.ToUnixTimeSeconds(),
            },
            issuer,
            audience);

    private static string SignCustomJwt(
        ECDsa ecdsa,
        Dictionary<string, object> claims,
        string issuer = JwtOptions.Issuer,
        string audience = JwtOptions.Audience)
    {
        var key = new ECDsaSecurityKey(ecdsa) { CryptoProviderFactory = new CryptoProviderFactory { CacheSignatureProviders = false } };
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Audience = audience,
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.EcdsaSha256),
            Claims = claims,
        };
        return new JsonWebTokenHandler { SetDefaultTimesOnTokenCreation = false }.CreateToken(descriptor);
    }

    private static string BuildUnsignedAlgNoneJwt(Guid userId, Guid sessionId, DateTimeOffset authTime, DateTimeOffset expiresAt)
    {
        var header = Base64Url.EncodeToString(Encoding.UTF8.GetBytes("""{"alg":"none","typ":"JWT"}"""));
        var payload = Base64Url.EncodeToString(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new
        {
            iss = JwtOptions.Issuer,
            aud = JwtOptions.Audience,
            sub = userId.ToString(),
            sid = sessionId.ToString(),
            auth_time = authTime.ToUnixTimeSeconds(),
            iat = authTime.ToUnixTimeSeconds(),
            exp = expiresAt.ToUnixTimeSeconds(),
        })));
        return $"{header}.{payload}.";
    }

    private static async Task<bool> WaitForLockWaitAsync(
        string connectionString, string applicationName, Task competingTask, CancellationToken cancellationToken)
    {
        const int maxAttempts = 5000;
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(cancellationToken);
        await using var cmd = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = @appName AND wait_event_type = 'Lock')",
            conn);
        cmd.Parameters.AddWithValue("appName", applicationName);

        for (var attempt = 0; attempt < maxAttempts; attempt++)
        {
            if (competingTask.IsCompleted)
            {
                return false;
            }

            if (await cmd.ExecuteScalarAsync(cancellationToken) is true)
            {
                return true;
            }

            await Task.Yield();
        }

        return false;
    }

    private static bool IsForNoKeyUpdateOnSessions(string commandText)
    {
        var normalized = commandText.Replace("\"", string.Empty, StringComparison.Ordinal);
        return normalized.Contains("FROM sessions", StringComparison.OrdinalIgnoreCase)
            && normalized.Contains("FOR NO KEY UPDATE", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsInsertInto(string commandText, string tableName)
    {
        var normalized = commandText.Replace("\"", string.Empty, StringComparison.Ordinal).TrimStart();
        if (!normalized.StartsWith("INSERT INTO ", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var afterInsert = normalized["INSERT INTO ".Length..];
        var tableEnd = afterInsert.IndexOfAny([' ', '(', '\r', '\n', '\t']);
        var target = tableEnd >= 0 ? afterInsert[..tableEnd] : afterInsert;
        return target.Equals(tableName, StringComparison.OrdinalIgnoreCase)
            || target.Equals($"public.{tableName}", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsUpdateOn(string commandText, string tableName, string setColumn)
    {
        var normalized = commandText.Replace("\"", string.Empty, StringComparison.Ordinal).TrimStart();
        if (!normalized.StartsWith("UPDATE ", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var afterUpdate = normalized["UPDATE ".Length..];
        var tableEnd = afterUpdate.IndexOfAny([' ', '\r', '\n', '\t']);
        var target = tableEnd >= 0 ? afterUpdate[..tableEnd] : afterUpdate;
        var matchesTable = target.Equals(tableName, StringComparison.OrdinalIgnoreCase)
            || target.Equals($"public.{tableName}", StringComparison.OrdinalIgnoreCase);
        if (!matchesTable)
        {
            return false;
        }

        var whereIndex = normalized.IndexOf(" WHERE ", StringComparison.OrdinalIgnoreCase);
        if (whereIndex < 0)
        {
            whereIndex = normalized.IndexOf("\nWHERE ", StringComparison.OrdinalIgnoreCase);
        }

        var setClause = whereIndex >= 0 ? normalized[..whereIndex] : normalized;
        return setClause.Contains(setColumn, StringComparison.OrdinalIgnoreCase);
    }

    private sealed class OneShotCommandInterceptor : DbCommandInterceptor
    {
        private PendingAction? _pending;

        public bool WasTriggered { get; private set; }

        public void Arm(Func<string, bool> matches, Func<CancellationToken, Task> action) =>
            Arm(matches, (_, ct) => action(ct));

        public void Arm(Func<string, bool> matches, Func<DbCommand, CancellationToken, Task> action)
        {
            WasTriggered = false;
            Volatile.Write(ref _pending, new PendingAction(matches, action));
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            await TryRunPendingAsync(command, cancellationToken);
            return result;
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            await TryRunPendingAsync(command, cancellationToken);
            return result;
        }

        private async Task TryRunPendingAsync(DbCommand command, CancellationToken cancellationToken)
        {
            var pending = Volatile.Read(ref _pending);
            if (pending is not null
                && pending.Matches(command.CommandText)
                && ReferenceEquals(Interlocked.CompareExchange(ref _pending, null, pending), pending))
            {
                WasTriggered = true;
                await pending.Action(command, cancellationToken);
            }
        }

        private sealed record PendingAction(Func<string, bool> Matches, Func<DbCommand, CancellationToken, Task> Action);
    }

    private sealed class RejectEmailOutbox : IEmailOutbox
    {
        public void Enqueue(EmailRequest request) =>
            throw new InvalidOperationException("Logout không được xếp email.");

        public Task<bool> HoldClaimAsync(Guid outboxId, DateTimeOffset claimedUntil, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Logout không được giữ email.");

        public Task<int> CancelPendingAsync(Guid userId, EmailKind kind, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Logout không được hủy email.");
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
