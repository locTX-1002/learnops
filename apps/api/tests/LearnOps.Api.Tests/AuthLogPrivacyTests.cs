using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Passwords;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;

namespace LearnOps.Api.Tests;

// NFR-07, TC-75 (phần xác thực): log JSON không chứa mật khẩu, token, link, mã 6 số hay email.
public sealed partial class AuthLogPrivacyTests(DatabaseFixture database)
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 23, 10, 0, 0, TimeSpan.Zero);
    private const string TraceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    private const string ValidTurnstile = "turnstile-ok";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC75b_Log_khong_chua_mat_khau_token_ma_6_so_hay_email_trong_cac_luong_xac_thuc()
    {
        // Ghi mật khẩu, token, mã hay email vào log thì đỏ. Đường dẫn có token được che ở hai lớp
        // (RequestLogMiddleware và SafeJsonFormatter): bỏ cả hai mới đỏ.
        // Phần còn lại của TC-75 chưa có ở đây: a) ghi chú và BFF, c) giữ log 7 ngày trên Render.
        var sepConn = await database.CreateSeparateDatabaseAsync();
        try
        {
            var clock = new FakeTimeProvider(BaseTime);
            var logs = new LogCollector();
            var sender = new SignupTests.RecordingEmailSender();
            var turnstile = new PasswordResetTests.ConfigurableTurnstile();
            var hibp = new PasswordResetTests.CountingHibpHandler();
            var hmacKey = ApiFactory.GenerateTestCodeHmacKey();
            var emailContentKey = ApiFactory.GenerateTestEmailContentKey();

            await using var api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
                builder.UseSetting(SignupOptions.CodeHmacKeyName, hmacKey);
                builder.UseSetting(SignupOptions.PublicUrlName, ApiFactory.TestPublicUrl);
                builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", sepConn);
                builder.UseSetting("EMAIL_PROVIDER", "smtp");
                builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
                builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
                builder.UseSetting("EMAIL_CONTENT_KEY", emailContentKey);
                builder.UseSetting("SMTP_HOST", "127.0.0.1");
                builder.UseSetting("SMTP_PORT", "1");
                builder.UseSetting("SMTP_SECURITY", "none");
                builder.ConfigureLogging(logging => logging.AddProvider(logs));
                builder.ConfigureTestServices(services =>
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(clock);
                    services.RemoveAll<ITurnstileVerifier>();
                    services.AddSingleton<ITurnstileVerifier>(turnstile);
                    services.AddHttpClient<IPwnedPasswordChecker, HibpPasswordChecker>(
                            c => c.Timeout = HibpPasswordChecker.RequestTimeout)
                        .ConfigurePrimaryHttpMessageHandler(() => new NonDisposingHandler(hibp));
                    services.RemoveAll<IEmailSender>();
                    services.AddSingleton<IEmailSender>(sender);
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                });
            });

            const string emailA = "privacy-a@learnops.test";
            const string signupEmail = "privacy-signup@learnops.test";
            const string displayNameA = "TenBiMatA-739102";
            const string signupDisplayName = "TenBiMatSignup-582914";
            const string oldPassword = "OldSecret@2026-Password";
            const string wrongPassword = "WrongSecret@2026-Password";
            const string newPassword = "NewSecret@2026-Password";
            const string signupPassword = "SignupSecret@2026-Password";
            const string clientIp = "203.0.113.55";

            await using (var db = DatabaseFixture.CreateContext(sepConn))
            {
                var hasher = new PasswordHasher<User>();
                var user = new User
                {
                    Email = emailA,
                    EmailVerifiedAt = BaseTime.AddDays(-1),
                    DisplayName = displayNameA,
                    SecurityStamp = SignupCrypto.GenerateSecurityStamp(),
                    UiLanguage = UiLanguage.Vi,
                    UiTheme = UiTheme.System,
                    AiEnabled = true,
                    Status = AccountStatus.Active,
                    CreatedAt = BaseTime.AddDays(-1),
                    UpdatedAt = BaseTime.AddDays(-1),
                };
                user.PasswordHash = hasher.HashPassword(user, oldPassword);
                db.Users.Add(user);
                await db.SaveChangesAsync(Ct);
            }

            using var client = api.CreateClient();
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, clientIp);
            client.DefaultRequestHeaders.Add("traceparent", $"00-{TraceId}-00f067aa0ba902b7-01");

            // 1. Đăng nhập sai rồi đăng nhập đúng.
            var logsBeforeLogin = logs.Lines.Count;
            using (var badLogin = await client.PostAsJsonAsync(
                       "/api/auth/login",
                       new { email = emailA, password = wrongPassword, turnstileToken = ValidTurnstile },
                       Ct))
            {
                await ProblemAssert.IsAsync(badLogin, HttpStatusCode.Unauthorized, "invalid_credentials");
            }

            string accessToken1;
            string refreshToken1;
            using (var okLogin = await client.PostAsJsonAsync(
                       "/api/auth/login",
                       new { email = emailA, password = oldPassword, turnstileToken = ValidTurnstile },
                       Ct))
            {
                Assert.Equal(HttpStatusCode.OK, okLogin.StatusCode);
                var body = await okLogin.Content.ReadFromJsonAsync<JsonElement>(Ct);
                accessToken1 = body.GetProperty("accessToken").GetString()!;
                refreshToken1 = body.GetProperty("refreshToken").GetString()!;
            }

            Assert.True(logs.Lines.Count > logsBeforeLogin, "Luồng đăng nhập phải ghi ít nhất một dòng log.");

            // 2. Đổi mật khẩu.
            var logsBeforeChange = logs.Lines.Count;
            using (var changeReq = new HttpRequestMessage(HttpMethod.Post, "/api/auth/password/change"))
            {
                changeReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken1);
                changeReq.Content = JsonContent.Create(new { currentPassword = oldPassword, newPassword });
                using var changeRes = await client.SendAsync(changeReq, Ct);
                Assert.Equal(HttpStatusCode.NoContent, changeRes.StatusCode);
            }

            Assert.True(logs.Lines.Count > logsBeforeChange, "Luồng đổi mật khẩu phải ghi ít nhất một dòng log.");

            // 3. Xoay token và thử dùng lại token cũ.
            var logsBeforeRefresh = logs.Lines.Count;
            string accessToken2;
            string refreshToken2;
            using (var refreshRes = await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = refreshToken1 }, Ct))
            {
                Assert.Equal(HttpStatusCode.OK, refreshRes.StatusCode);
                var body = await refreshRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
                accessToken2 = body.GetProperty("accessToken").GetString()!;
                refreshToken2 = body.GetProperty("refreshToken").GetString()!;
            }

            using (var reuseRes = await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = refreshToken1 }, Ct))
            {
                var body = await ProblemAssert.IsAsync(reuseRes, HttpStatusCode.Unauthorized, "unauthenticated");
                Assert.Equal("reused", body.GetProperty("reason").GetString());
            }

            Assert.True(logs.Lines.Count > logsBeforeRefresh, "Luồng xoay token phải ghi ít nhất một dòng log.");

            // 4. Đăng ký mới (yêu cầu -> gửi email -> kiểm link -> nhập mã 6 số -> hoàn tất).
            var logsBeforeSignup = logs.Lines.Count;
            using (var signupRes = await client.PostAsJsonAsync(
                       "/api/auth/signup",
                       new { email = signupEmail, turnstileToken = ValidTurnstile, language = "vi" },
                       Ct))
            {
                Assert.Equal(HttpStatusCode.Accepted, signupRes.StatusCode);
            }

            var dispatcher = api.Services.GetRequiredService<EmailDispatcher>();
            await dispatcher.DispatchDueAsync(Ct);

            var sentSignup = sender.Sent.Single(x => x.Message.To == signupEmail).Message;
            var signupLinkToken = SignupLinkRegex().Match(sentSignup.Text).Groups[1].Value;
            var signupCode = SixDigitCodeRegex().Match(sentSignup.Text).Groups[1].Value;
            Assert.StartsWith("sg_", signupLinkToken, StringComparison.Ordinal);
            Assert.Equal(6, signupCode.Length);

            using (var checkLinkRes = await client.GetAsync($"/api/auth/signup/links/{signupLinkToken}", Ct))
            {
                Assert.Equal(HttpStatusCode.OK, checkLinkRes.StatusCode);
            }

            string completionToken;
            using (var verifyRes = await client.PostAsJsonAsync(
                       "/api/auth/signup/verify-code",
                       new { email = signupEmail, code = signupCode },
                       Ct))
            {
                Assert.Equal(HttpStatusCode.OK, verifyRes.StatusCode);
                var body = await verifyRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
                completionToken = body.GetProperty("completionToken").GetString()!;
            }

            string signupAccessToken;
            string signupRefreshToken;
            using (var completeRes = await client.PostAsJsonAsync(
                       "/api/auth/signup/complete",
                       new { completionToken, displayName = signupDisplayName, password = signupPassword },
                       Ct))
            {
                Assert.Equal(HttpStatusCode.Created, completeRes.StatusCode);
                var body = await completeRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
                signupAccessToken = body.GetProperty("accessToken").GetString()!;
                signupRefreshToken = body.GetProperty("refreshToken").GetString()!;
            }

            Assert.True(logs.Lines.Count > logsBeforeSignup, "Luồng đăng ký phải ghi ít nhất một dòng log.");

            // Khẳng định log thật sự được bắt, đúng JSON, mang traceId và che token trên đường dẫn trước khi quét bí mật.
            var lines = logs.Lines.ToList();
            Assert.NotEmpty(lines);
            Assert.Contains(lines, line => line.Contains(TraceId, StringComparison.Ordinal));
            Assert.Contains(lines, line => line.Contains("/api/auth/signup/links/***", StringComparison.Ordinal));

            string[] secrets =
            [
                emailA,
                signupEmail,
                displayNameA,
                signupDisplayName,
                oldPassword,
                wrongPassword,
                newPassword,
                signupPassword,
                accessToken1,
                refreshToken1,
                accessToken2,
                refreshToken2,
                signupAccessToken,
                signupRefreshToken,
                signupLinkToken,
                completionToken,
                clientIp,
                ApiFactory.CurrentKey,
                hmacKey,
                emailContentKey,
            ];

            var signupCodePattern = new Regex($@"(?<!\d){Regex.Escape(signupCode)}(?!\d)", RegexOptions.CultureInvariant);

            foreach (var line in lines)
            {
                using var doc = JsonDocument.Parse(line);
                Assert.True(doc.RootElement.TryGetProperty("message", out var messageProp), $"Dòng log thiếu trường message: {line}");
                Assert.Equal(JsonValueKind.String, messageProp.ValueKind);
                Assert.False(
                    signupCodePattern.IsMatch(messageProp.GetString()!),
                    $"Trường message chứa mã 6 số {signupCode}: {messageProp.GetString()}");

                if (doc.RootElement.TryGetProperty("exception", out var exceptionProp)
                    && exceptionProp.ValueKind == JsonValueKind.String)
                {
                    Assert.False(
                        signupCodePattern.IsMatch(exceptionProp.GetString()!),
                        $"Trường exception chứa mã 6 số {signupCode}: {exceptionProp.GetString()}");
                }

                foreach (var secret in secrets)
                {
                    Assert.DoesNotContain(secret, line, StringComparison.OrdinalIgnoreCase);
                }
            }
        }
        finally
        {
            DatabaseFixture.ReleasePool(sepConn);
        }
    }

    private sealed class NonDisposingHandler(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        protected override void Dispose(bool disposing)
        {
        }
    }

    [GeneratedRegex(@"https://learnops\.test/signup/set-password\?token=(sg_[A-Za-z0-9_-]+)")]
    private static partial Regex SignupLinkRegex();

    // Token trong link có thể chứa "-123456-", nên không dùng \b (coi "-" là ranh giới từ).
    [GeneratedRegex(@"(?<![\w-])(\d{6})(?![\w-])")]
    private static partial Regex SixDigitCodeRegex();
}
