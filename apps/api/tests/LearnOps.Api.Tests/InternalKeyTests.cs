using System.Net;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// ADR-0004, TC-102, TC-136.
public sealed class InternalKeyTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("sai-khoa")]
    [InlineData(ApiFactory.CurrentKey + "x")]
    public async Task Thieu_hoac_sai_khoa_tra_401(string? key)
    {
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/test/ok");
        if (key is not null)
        {
            request.Headers.Add(InternalKeyMiddleware.KeyHeader, key);
        }

        var response = await client.SendAsync(request, Ct);

        await ProblemAssert.IsAsync(response, HttpStatusCode.Unauthorized, "internal_key_invalid");
    }

    [Fact]
    public async Task Gui_hai_gia_tri_khoa_thi_tu_choi_du_co_gia_tri_dung()
    {
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/test/ok");
        request.Headers.Add(InternalKeyMiddleware.KeyHeader, [ApiFactory.CurrentKey, "khac"]);

        var response = await client.SendAsync(request, Ct);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData(ApiFactory.CurrentKey)]
    [InlineData(ApiFactory.PreviousKey)]
    public async Task Dang_xoay_khoa_thi_nhan_ca_hai(string key)
    {
        using var client = factory.CreateBffClient(key);

        Assert.Equal("ok", await client.GetStringAsync("/test/ok", Ct));
    }

    [Theory]
    [InlineData("203.0.113.7", "203.0.113.7")]
    [InlineData("2001:db8::7", "2001:db8::7")]
    [InlineData("2001:db8::7%1", "2001:db8::7")]
    [InlineData("::ffff:203.0.113.7", "203.0.113.7")]
    [InlineData("khong-phai-ip", "")]
    [InlineData(null, "")]
    public async Task Khoa_dung_thi_lay_IP_tu_BFF_va_bo_header_gia(string? sent, string expected)
    {
        using var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add("X-Forwarded-For", "198.51.100.1");
        if (sent is not null)
        {
            client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, sent);
        }

        // Phần sau của pipeline chỉ thấy IP đã kiểm, không thấy X-Forwarded-For và không thấy khóa.
        Assert.Equal($"{expected}||", await client.GetStringAsync("/test/ip", Ct));
    }

    // Kiểm thẳng bước kiểm cấu hình lúc khởi động; chạy cả host thì lỗi nhận được tùy lúc host bị đóng.
    [Theory]
    [InlineData("", "", InternalKeyOptions.CurrentName)]
    [InlineData("qua-ngan", "", InternalKeyOptions.CurrentName)]
    [InlineData(ApiFactory.CurrentKey, "qua-ngan", InternalKeyOptions.PreviousName)]
    public void Cau_hinh_khoa_sai_thi_khong_khoi_dong(string current, string previous, string wrongName)
    {
        var error = Assert.Throws<OptionsValidationException>(() => ValidateOnStart(current, previous));

        Assert.Contains(wrongName + " phải", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("")]
    [InlineData(ApiFactory.PreviousKey)]
    public void Cau_hinh_khoa_dung_thi_khoi_dong(string previous) => ValidateOnStart(ApiFactory.CurrentKey, previous);

    private static void ValidateOnStart(string current, string previous)
    {
        var configuration = new ConfigurationManager
        {
            [InternalKeyOptions.CurrentName] = current,
            [InternalKeyOptions.PreviousName] = previous,
        };
        var services = new ServiceCollection();
        services.AddInternalKey(configuration);
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();
    }
}
