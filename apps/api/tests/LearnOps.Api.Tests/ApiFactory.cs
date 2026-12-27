using System.Security.Claims;
using System.Security.Cryptography;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Ops;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LearnOps.Api.Tests;

/// <summary>API chạy trong bộ nhớ với khóa nội bộ giả và vài đường dẫn chỉ có trong test.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    public const string CurrentKey = "test-current-key-0123456789abcdef-0123456789";
    public const string PreviousKey = "test-previous-key-0123456789abcdef-012345678";
    public const string TestTurnstileSecret = "1x0000000000000000000000000000000AA";
    public const string TestPublicUrl = "https://learnops.test";
    public const string UserHeader = "X-Test-User";

    public static string GenerateTestSigningKeyPem()
    {
        using var ecdsa = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        return ecdsa.ExportPkcs8PrivateKeyPem();
    }

    public static string GenerateTestCodeHmacKey() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    public static string GenerateTestEmailContentKey() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(EmailOptions.ContentKeyLength));

    /// <summary>Trần BR-37 cho host dùng DB chung: DB chung tích lũy users của mọi class test.</summary>
    public const string SharedDbMaxAccounts = "1000000";

    public LogCollector Logs { get; } = new();

    public HttpClient CreateBffClient(string key = CurrentKey, string? clientIp = null)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, key);
        if (clientIp is not null)
        {
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, clientIp);
        }

        return client;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Không dùng Development để test không đọc file .env của máy dev.
        builder.UseEnvironment("Testing");
        builder.UseSetting("INTERNAL_API_KEY", CurrentKey);
        builder.UseSetting("INTERNAL_API_KEY_PREVIOUS", PreviousKey);
        builder.UseSetting("Auth:JwtSigningKey", GenerateTestSigningKeyPem());
        builder.UseSetting("Auth:CodeHmacKey", GenerateTestCodeHmacKey());
        builder.UseSetting("App:PublicUrl", TestPublicUrl);
        builder.UseSetting("Turnstile:SecretKey", TestTurnstileSecret);

        // Các test dùng factory này không chạm DB; chuỗi chỉ để API khởi động được.
        builder.UseSetting("ConnectionStrings:Api", "Host=127.0.0.1;Port=1;Database=khong-dung");
        builder.UseSetting("EMAIL_PROVIDER", "smtp");
        builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
        builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
        builder.UseSetting("EMAIL_CONTENT_KEY", GenerateTestEmailContentKey());
        builder.UseSetting("SMTP_HOST", "127.0.0.1");
        builder.UseSetting("SMTP_PORT", "1");
        builder.UseSetting("SMTP_SECURITY", "none");
        builder.ConfigureLogging(logging => logging.AddProvider(Logs));
        builder.ConfigureServices(services =>
        {
            services.AddSingleton<IStartupFilter, TestPipeline>();
            services.Remove(services.Single(service => service.ImplementationType == typeof(EmailWorker)));
            services.Remove(services.Single(service => service.ImplementationType == typeof(OpsCheckWorker)));
        });
    }

    private sealed class TestPipeline : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            // Giả người dùng đã đăng nhập; token thật làm ở phần xác thực.
            app.Use((context, rest) =>
            {
                if (context.Request.Headers.TryGetValue(UserHeader, out var user))
                {
                    context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", user.ToString())], "Test"));
                }

                return rest(context);
            });

            next(app);

            // Request không khớp API nào sẽ đi tiếp tới đây, sau toàn bộ middleware thật.
            app.Map("/test/throw", branch => branch.Run(_ => throw new InvalidOperationException("chi-tiet-noi-bo")));
            app.Map("/test/bad-request", branch => branch.Run(_ => throw new BadHttpRequestException("chi-tiet-noi-bo")));
            app.Map("/test/ip", branch => branch.Run(context =>
                context.Response.WriteAsync(
                    $"{context.Connection.RemoteIpAddress}|{context.Request.Headers["X-Forwarded-For"]}|{context.Request.Headers[InternalKeyMiddleware.KeyHeader]}")));
            app.Map("/test/ok", branch => branch.Run(context => context.Response.WriteAsync("ok")));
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
