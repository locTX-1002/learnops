using System.Text.Json;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Common.Logging;

namespace LearnOps.Api.Tests;

// NFR-07, TC-75, TC-161, STRIDE I5: log có mã tra cứu nhưng không có dữ liệu nhạy cảm.
public sealed class RequestLogTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Log_co_trace_id_nhung_khong_co_duong_dan_khoa_hay_IP()
    {
        const string traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
        await using var factory = new ApiFactory();
        using var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add("traceparent", $"00-{traceId}-00f067aa0ba902b7-01");
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, "203.0.113.7");

        using var notFound = await client.GetAsync("/api/khong-ton-tai/BI-MAT-123?email=a@learnops.test", Ct);
        using var failed = await client.GetAsync("/test/throw/BI-MAT-123", Ct);

        // Chỉ xét log sẽ được in ra với mức log trong appsettings.json.
        var lines = factory.Logs.Lines.ToList();
        Assert.Contains(lines, line => line.Contains("404", StringComparison.Ordinal) && line.Contains(traceId, StringComparison.Ordinal));
        Assert.Contains(lines, line => line.Contains("500", StringComparison.Ordinal) && line.Contains(traceId, StringComparison.Ordinal));
        Assert.All(lines, line =>
        {
            using var json = JsonDocument.Parse(line);
            Assert.DoesNotContain("BI-MAT-123", line, StringComparison.Ordinal);
            Assert.DoesNotContain("a@learnops.test", line, StringComparison.Ordinal);
            Assert.DoesNotContain(ApiFactory.CurrentKey, line, StringComparison.Ordinal);
            Assert.DoesNotContain("203.0.113.7", line, StringComparison.Ordinal);
        });
    }

    [Theory]
    [InlineData("/api/auth/signup/links/sg_SECRET-123", "/api/auth/signup/links/***")]
    [InlineData("/api/auth/signup/links/{token}", "/api/auth/signup/links/***")]
    [InlineData("/api/auth/password-reset/links/pr_SECRET-456?x=1", "/api/auth/password-reset/links/***?x=1")]
    [InlineData("/api/auth/password-reset/links/{token}", "/api/auth/password-reset/links/***")]
    public void TokenPathMask_che_token_link_dang_ky_va_dat_lai_mat_khau(string input, string expected) =>
        Assert.Equal(expected, TokenPathMask.Mask(input));

    [Fact]
    public async Task Health_khong_ghi_log_moi_lan_goi()
    {
        await using var factory = new ApiFactory();
        using var client = factory.CreateClient();

        await client.GetStringAsync("/health", Ct);

        Assert.DoesNotContain(factory.Logs.Lines, line => line.Contains(typeof(RequestLogMiddleware).FullName!, StringComparison.Ordinal));
    }
}
