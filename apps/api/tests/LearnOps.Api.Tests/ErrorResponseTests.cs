using System.Globalization;
using System.Net;
using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Tests;

// Mẫu lỗi chung ở docs/api/README.md.
public sealed class ErrorResponseTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Loi_khong_luong_truoc_tra_500_khong_lo_chi_tiet()
    {
        using var client = factory.CreateBffClient();

        var response = await client.GetAsync("/test/throw", Ct);

        await ProblemAssert.IsAsync(response, HttpStatusCode.InternalServerError, "internal_error");
        Assert.DoesNotContain("chi-tiet-noi-bo", await response.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Request_sai_dang_tra_400_khong_phai_500()
    {
        using var client = factory.CreateBffClient();

        var response = await client.GetAsync("/test/bad-request", Ct);

        await ProblemAssert.IsAsync(response, HttpStatusCode.BadRequest, "validation_failed");
    }

    [Theory]
    [InlineData(null, "Không tìm thấy")]
    [InlineData("vi", "Không tìm thấy")]
    [InlineData("en", "Not found")]
    [InlineData("en-US,en;q=0.9,vi;q=0.5", "Not found")]
    [InlineData("fr", "Không tìm thấy")]
    public async Task Duong_dan_khong_co_tra_404_theo_ngon_ngu(string? language, string title)
    {
        using var client = factory.CreateBffClient();
        if (language is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", language);
        }

        var body = await ProblemAssert.IsAsync(await client.GetAsync("/khong-co", Ct), HttpStatusCode.NotFound, "not_found");

        Assert.Equal(title, body.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Client_chi_nhan_html_van_nhan_dung_mau_loi()
    {
        using var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add("Accept", "text/html");

        await ProblemAssert.IsAsync(await client.GetAsync("/khong-co", Ct), HttpStatusCode.NotFound, "not_found");
    }

    [Fact]
    public async Task TraceId_noi_tiep_trace_cua_BFF()
    {
        const string traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
        using var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add("traceparent", $"00-{traceId}-00f067aa0ba902b7-01");

        var body = await ProblemAssert.IsAsync(await client.GetAsync("/khong-co", Ct), HttpStatusCode.NotFound, "not_found");

        Assert.Contains(traceId, body.GetProperty("traceId").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public void Moi_ma_loi_co_du_chu_tieng_Viet_va_tieng_Anh()
    {
        var texts = factory.Services.GetRequiredService<IStringLocalizer<ErrorTexts>>();
        var previous = CultureInfo.CurrentUICulture;
        try
        {
            foreach (var error in ApiError.All)
            {
                foreach (var key in new[] { $"{error.Code}.title", $"{error.Code}.detail" })
                {
                    CultureInfo.CurrentUICulture = new CultureInfo("vi");
                    var vi = texts[key];
                    CultureInfo.CurrentUICulture = new CultureInfo("en");
                    var en = texts[key];

                    Assert.False(vi.ResourceNotFound, key);
                    Assert.False(en.ResourceNotFound, key);
                    Assert.NotEqual(vi.Value, en.Value);
                }
            }
        }
        finally
        {
            CultureInfo.CurrentUICulture = previous;
        }
    }
}
