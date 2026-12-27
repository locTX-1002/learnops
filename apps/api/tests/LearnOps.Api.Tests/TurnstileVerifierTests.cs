using System.Diagnostics;
using System.Net;
using System.Text;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Turnstile;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// BR-46, STRIDE D4: kiểm Turnstile với handler giả và kiểm validator thiếu secret.
public sealed class TurnstileVerifierTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Success_true_tra_Passed_va_gui_dung_form()
    {
        string? capturedBody = null;
        Uri? capturedUri = null;
        var logs = new LogCollector();
        var verifier = CreateVerifier(async (request, ct) =>
        {
            capturedUri = request.RequestUri;
            capturedBody = await request.Content!.ReadAsStringAsync(ct);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"success":true}""", Encoding.UTF8, "application/json"),
            };
        }, logs);

        var result = await verifier.VerifyAsync("tok-abc", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Passed, result);
        Assert.Equal(TurnstileOptions.VerifyUri, capturedUri);
        Assert.NotNull(capturedBody);
        Assert.Contains("secret=secret-xyz", capturedBody, StringComparison.Ordinal);
        Assert.Contains("response=tok-abc", capturedBody, StringComparison.Ordinal);
        Assert.Contains("remoteip=203.0.113.5", capturedBody, StringComparison.Ordinal);
        AssertLogsClean(logs, "tok-abc", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Success_false_tra_Failed()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"success":false,"error-codes":["invalid-input-response"]}""", Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-bad", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Failed, result);
        AssertLogsClean(logs, "tok-bad", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Success_false_timeout_or_duplicate_tra_Failed()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"success":false,"error-codes":["timeout-or-duplicate"]}""", Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-dup", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Failed, result);
        AssertLogsClean(logs, "tok-dup", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Success_false_internal_error_tra_Unavailable_va_ghi_canh_bao()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"success":false,"error-codes":["internal-error"]}""", Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-cf", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal));
        AssertLogsClean(logs, "tok-cf", "secret-xyz", "203.0.113.5");
    }

    [Theory]
    [InlineData("missing-input-secret")]
    [InlineData("invalid-input-secret")]
    public async Task Success_false_loi_cau_hinh_secret_tra_Unavailable_va_ghi_LogError(string errorCode)
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent($$"""{"success":false,"error-codes":["{{errorCode}}"]}""", Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-cfg", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("\"level\":\"Error\"", StringComparison.Ordinal));
        AssertLogsClean(logs, "tok-cfg", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Token_rong_hoac_null_tra_Failed_va_khong_gui_request()
    {
        var called = 0;
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) =>
        {
            called++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        }, logs);

        Assert.Equal(TurnstileResult.Failed, await verifier.VerifyAsync(null, IPAddress.Parse("203.0.113.5"), Ct));
        Assert.Equal(TurnstileResult.Failed, await verifier.VerifyAsync("", IPAddress.Parse("203.0.113.5"), Ct));
        Assert.Equal(TurnstileResult.Failed, await verifier.VerifyAsync("   ", IPAddress.Parse("203.0.113.5"), Ct));
        Assert.Equal(TurnstileResult.Failed, await verifier.VerifyAsync(new string('t', TurnstileOptions.MaxTokenLength + 1), IPAddress.Parse("203.0.113.5"), Ct));
        Assert.Equal(0, called);
    }

    [Fact]
    public async Task Cham_hon_3_giay_tra_Unavailable_va_khong_cho_het_4_giay()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier(async (_, ct) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(4), ct);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"success":true}""", Encoding.UTF8, "application/json"),
            };
        }, logs);

        var sw = Stopwatch.StartNew();
        var result = await verifier.VerifyAsync("tok-slow", IPAddress.Parse("203.0.113.5"), Ct);
        sw.Stop();

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.True(sw.Elapsed < TimeSpan.FromSeconds(3.8), $"Quá thời gian: {sw.Elapsed}");
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase));
        AssertLogsClean(logs, "tok-slow", "secret-xyz", "203.0.113.5");
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.Created)]
    public async Task Http_khac_200_tra_Unavailable_va_ghi_canh_bao(HttpStatusCode status)
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(status)
        {
            Content = new StringContent("""{"success":true}""", Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-http", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase));
        AssertLogsClean(logs, "tok-http", "secret-xyz", "203.0.113.5");
    }

    [Theory]
    [InlineData("{not-json")]
    [InlineData("{}")]
    [InlineData("""{"success":"true"}""")]
    public async Task Json_hong_hoac_thieu_success_hop_le_tra_Unavailable_va_ghi_canh_bao(string payload)
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json"),
        }), logs);

        var result = await verifier.VerifyAsync("tok-json", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase));
        AssertLogsClean(logs, "tok-json", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Loi_mang_tra_Unavailable_va_ghi_canh_bao()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => throw new HttpRequestException("mang-dut"), logs);

        var result = await verifier.VerifyAsync("tok-net", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.OrdinalIgnoreCase));
        AssertLogsClean(logs, "tok-net", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Loi_HttpIOException_tra_Unavailable_va_ghi_canh_bao()
    {
        var logs = new LogCollector();
        var verifier = CreateVerifier((_, _) => throw new HttpIOException(HttpRequestError.ResponseEnded, "dut-ket-noi"), logs);

        var result = await verifier.VerifyAsync("tok-io", IPAddress.Parse("203.0.113.5"), Ct);

        Assert.Equal(TurnstileResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("Turnstile lỗi đọc phản hồi", StringComparison.Ordinal));
        AssertLogsClean(logs, "tok-io", "secret-xyz", "203.0.113.5");
    }

    [Fact]
    public async Task Caller_huy_CancellationToken_nem_OperationCanceledException()
    {
        var logs = new LogCollector();
        using var cts = new CancellationTokenSource();
        var verifier = CreateVerifier(async (_, ct) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        }, logs);

        await cts.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => verifier.VerifyAsync("tok-cancel", IPAddress.Parse("203.0.113.5"), cts.Token));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Thieu_hoac_rong_Turnstile_SecretKey_thi_khong_khoi_dong_va_bao_ro_ten_bien(string? secretKey)
    {
        var services = new ServiceCollection();
        var data = new Dictionary<string, string?>
        {
            ["EMAIL_PROVIDER"] = "smtp",
            ["EMAIL_FROM"] = "LearnOps <no-reply@learnops.test>",
            ["OPS_ALERT_EMAIL"] = "van-hanh@learnops.test",
            ["EMAIL_CONTENT_KEY"] = ApiFactory.GenerateTestEmailContentKey(),
            ["SMTP_HOST"] = "127.0.0.1",
            ["SMTP_PORT"] = "1",
            ["SMTP_SECURITY"] = "none",
        };
        if (secretKey is not null)
        {
            data[TurnstileOptions.SecretKeyName] = secretKey;
        }

        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(data)
            .Build();
        services.AddPlatformModule(config);
        using var provider = services.BuildServiceProvider();

        var ex = Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IStartupValidator>().Validate());
        Assert.Contains(TurnstileOptions.SecretKeyEnvName, ex.Message, StringComparison.Ordinal);
        Assert.Contains("Thiếu biến môi trường", ex.Message, StringComparison.Ordinal);
    }

    private static TurnstileVerifier CreateVerifier(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler,
        LogCollector logs)
    {
        var client = new HttpClient(new StubHandler(handler)) { Timeout = TurnstileOptions.Timeout };
        var options = Options.Create(new TurnstileOptions { SecretKey = "secret-xyz" });
        using var loggerFactory = LoggerFactory.Create(builder => builder.AddProvider(logs));
        return new TurnstileVerifier(client, options, loggerFactory.CreateLogger<TurnstileVerifier>());
    }

    private static void AssertLogsClean(LogCollector logs, params string[] secrets)
    {
        foreach (var line in logs.Lines)
        {
            foreach (var secret in secrets)
            {
                Assert.DoesNotContain(secret, line, StringComparison.Ordinal);
            }
        }
    }

    private sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            handler(request, cancellationToken);
    }
}
