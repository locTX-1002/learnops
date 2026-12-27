using System.Net.Http.Json;
using System.Text.Json;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace LearnOps.Api.Tests;

/// <summary>API thật + worker thật + Postgres thật + SMTP thật tới Mailpit, cùng image với docker-compose.yml.</summary>
public sealed class EmailEndToEndTests(DatabaseFixture database) : IAsyncLifetime
{
    private readonly IContainer _mailpit = new ContainerBuilder("axllent/mailpit:v1.35.1")
        .WithPortBinding(1025, assignRandomHostPort: true)
        .WithPortBinding(8025, assignRandomHostPort: true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(request => request.ForPort(8025).ForPath("/readyz")))
        .Build();

    private WebApplicationFactory<Program> _api = null!;
    private string _connectionString = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        var connectionString = _connectionString = await database.CreateSeparateDatabaseAsync();
        await _mailpit.StartAsync();
        _api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", ApiFactory.GenerateTestSigningKeyPem());
            builder.UseSetting("Auth:CodeHmacKey", ApiFactory.GenerateTestCodeHmacKey());
            builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", connectionString);
            builder.UseSetting("EMAIL_PROVIDER", "smtp");
            builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
            builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
            builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
            builder.UseSetting("SMTP_HOST", _mailpit.Hostname);
            builder.UseSetting("SMTP_PORT", _mailpit.GetMappedPublicPort(1025).ToString(System.Globalization.CultureInfo.InvariantCulture));
            builder.UseSetting("SMTP_SECURITY", "none");
        });
        _api.CreateClient().Dispose();
    }

    public async ValueTask DisposeAsync()
    {
        await _api.DisposeAsync();
        await _mailpit.DisposeAsync();
        DatabaseFixture.ReleasePool(_connectionString);
    }

    [Fact]
    public async Task Email_toi_hop_thu_ngay_sau_khi_commit_dung_ngon_ngu_va_khong_chay_HTML_la()
    {
        // Cho worker qua lượt kiểm đầu tiên, để chắc là tín hiệu đánh thức nó chứ không phải lượt khởi động.
        await Task.Delay(TimeSpan.FromSeconds(2), Ct);
        await using var scope = _api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
        var outbox = scope.ServiceProvider.GetRequiredService<IEmailOutbox>();
        var at = new DateTimeOffset(2026, 12, 20, 20, 5, 0, TimeSpan.Zero);

        await using (var transaction = await db.Database.BeginTransactionAsync(Ct))
        {
            outbox.Enqueue(new EmailRequest(
                EmailKind.TokenReuseAlert, "vi@learnops.test", UiLanguage.Vi, Payload: new TokenReuseAlertPayload("<b>Chrome</b>", at)));
            outbox.Enqueue(new EmailRequest(
                EmailKind.TokenReuseAlert, "en@learnops.test", UiLanguage.En, Payload: new TokenReuseAlertPayload(null, at)));
            await db.SaveChangesAsync(Ct);
            await transaction.CommitAsync(Ct);
        }

        var vi = await WaitForEmailAsync("vi@learnops.test");
        var en = await WaitForEmailAsync("en@learnops.test");

        Assert.Equal("LearnOps đã đăng xuất một thiết bị của bạn", vi.GetProperty("Subject").GetString());
        Assert.Equal("no-reply@learnops.test", vi.GetProperty("From").GetProperty("Address").GetString());
        Assert.Contains("<b>Chrome</b> lúc 21/12/2026 03:05 (giờ Việt Nam)", vi.GetProperty("Text").GetString(), StringComparison.Ordinal);
        Assert.Contains("&lt;b&gt;Chrome&lt;/b&gt;", vi.GetProperty("HTML").GetString(), StringComparison.Ordinal);
        Assert.Equal("LearnOps signed out one of your devices", en.GetProperty("Subject").GetString());
        Assert.Contains("an unknown device", en.GetProperty("Text").GetString(), StringComparison.Ordinal);

        // Mailpit có thư có thể trước lúc worker ghi xong kết quả: chờ tới khi cả hai dòng là sent.
        for (var i = 0; i < 50 && await db.EmailOutbox.AnyAsync(x => x.Status != EmailStatus.Sent, Ct); i++)
        {
            await Task.Delay(100, Ct);
        }

        var rows = await db.EmailOutbox.AsNoTracking().ToListAsync(Ct);
        Assert.Equal(2, rows.Count);
        Assert.All(rows, row => Assert.Equal((EmailStatus.Sent, true, (DateTimeOffset?)null), (row.Status, row.SentAt is not null, row.ClaimedUntil)));
    }

    private async Task<JsonElement> WaitForEmailAsync(string to)
    {
        using var mailpit = new HttpClient { BaseAddress = new Uri($"http://{_mailpit.Hostname}:{_mailpit.GetMappedPublicPort(8025)}/") };
        for (var i = 0; i < 100; i++)
        {
            var found = await mailpit.GetFromJsonAsync<JsonElement>($"api/v1/search?query=to:{to}", Ct);
            if (found.GetProperty("messages") is { ValueKind: JsonValueKind.Array } messages && messages.GetArrayLength() > 0)
            {
                Assert.Equal(1, messages.GetArrayLength());
                return await mailpit.GetFromJsonAsync<JsonElement>($"api/v1/message/{messages[0].GetProperty("ID").GetString()}", Ct);
            }

            await Task.Delay(100, Ct);
        }

        throw new TimeoutException($"Không thấy email gửi tới {to} sau 10 giây.");
    }
}
