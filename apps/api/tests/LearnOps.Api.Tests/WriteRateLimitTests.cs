using System.Net;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// NFR-02, BR-47, TC-99: 60 lần tạo/sửa mỗi phút mỗi người dùng.
public sealed class WriteRateLimitTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC99_Lan_ghi_thu_61_tra_429_con_doc_va_nguoi_khac_khong_bi_anh_huong()
    {
        // Đổi giới hạn 60 lần ghi/phút hoặc header Retry-After trong WriteRateLimit thì đỏ.
        using var userA = ClientFor($"user-a-{Guid.NewGuid():N}");
        using var userB = ClientFor($"user-b-{Guid.NewGuid():N}");

        for (var i = 1; i <= 60; i++)
        {
            using var ok = await userA.PostAsync("/test/ok", null, Ct);
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        }

        using var blocked = await userA.PostAsync("/test/ok", null, Ct);
        var body = await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.InRange(blocked.Headers.RetryAfter!.Delta!.Value.TotalSeconds, 1, 60);
        Assert.InRange(body.GetProperty("retryAfterSeconds").GetInt32(), 1, 60);

        using var read = await userA.GetAsync("/test/ok", Ct);
        using var other = await userB.PostAsync("/test/ok", null, Ct);
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        Assert.Equal(HttpStatusCode.OK, other.StatusCode);
    }

    [Fact]
    public async Task TC99_Het_cua_so_gioi_han_ghi_thi_goi_lai_duoc()
    {
        // Đổi Window về TimeSpan.FromMinutes(1) ghi cứng trong WriteRateLimit.cs thì đỏ.
        using var shortWindowFactory = factory.WithWebHostBuilder(builder =>
            builder.UseSetting(WriteRateLimitOptions.WindowName, "00:00:03"));
        using var user = shortWindowFactory.CreateClient();
        user.DefaultRequestHeaders.Add(ApiFactory.UserHeader, $"user-window-{Guid.NewGuid():N}");
        user.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);

        for (var i = 1; i <= 60; i++)
        {
            using var ok = await user.PostAsync("/test/ok", null, Ct);
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        }

        using var blocked = await user.PostAsync("/test/ok", null, Ct);
        var body = await ProblemAssert.IsAsync(blocked, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(blocked.Headers.RetryAfter!.Delta!.Value.TotalSeconds >= 1);
        Assert.True(body.GetProperty("retryAfterSeconds").GetInt32() >= 1);

        // FixedWindowRateLimiter chạy theo đồng hồ thật (không nhận TimeProvider) nên thử lại tới khi cửa sổ mới mở, tối đa 15 giây.
        // Cửa sổ 3 giây đủ rộng để 61 request đầu nằm chung một cửa sổ cả khi máy đang tải nặng.
        var status = HttpStatusCode.TooManyRequests;
        for (var i = 0; i < 60 && status == HttpStatusCode.TooManyRequests; i++)
        {
            await Task.Delay(TimeSpan.FromMilliseconds(250), Ct);
            using var retried = await user.PostAsync("/test/ok", null, Ct);
            status = retried.StatusCode;
        }

        Assert.Equal(HttpStatusCode.OK, status);
    }

    [Fact]
    public void WriteWindow_mac_dinh_1_phut_va_nhan_cua_so_ngan_hop_le()
    {
        using var defaultProvider = BuildProvider(null);
        defaultProvider.GetRequiredService<IStartupValidator>().Validate();
        Assert.Equal(TimeSpan.FromMinutes(1), defaultProvider.GetRequiredService<IOptions<WriteRateLimitOptions>>().Value.Window);

        using var shortProvider = BuildProvider("00:00:00.250");
        shortProvider.GetRequiredService<IStartupValidator>().Validate();
        Assert.Equal(TimeSpan.FromMilliseconds(250), shortProvider.GetRequiredService<IOptions<WriteRateLimitOptions>>().Value.Window);
    }

    [Theory]
    [InlineData("00:00:00")]
    [InlineData("-00:00:01")]
    [InlineData("abc")]
    [InlineData("02:00:00")]
    [InlineData("1")]
    public void WriteWindow_khong_hop_le_khong_khoi_dong_va_neu_ten_bien(string rawWindow)
    {
        using var provider = BuildProvider(rawWindow);
        var ex = Assert.Throws<OptionsValidationException>(() =>
            provider.GetRequiredService<IStartupValidator>().Validate());

        Assert.Contains(WriteRateLimitOptions.WindowEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void WriteWindow_gan_truc_tiep_khong_duong_khong_khoi_dong(int seconds)
    {
        var options = new WriteRateLimitOptions { Window = TimeSpan.FromSeconds(seconds) };
        var error = options.FindError();
        Assert.NotNull(error);
        Assert.Contains(WriteRateLimitOptions.WindowEnvName, error, StringComparison.Ordinal);
    }

    private static ServiceProvider BuildProvider(string? rawWindow)
    {
        var settings = new Dictionary<string, string?>();
        if (rawWindow is not null)
        {
            settings[WriteRateLimitOptions.WindowName] = rawWindow;
        }

        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        services.AddWriteRateLimit(configuration);
        return services.BuildServiceProvider();
    }

    private HttpClient ClientFor(string user)
    {
        var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add(ApiFactory.UserHeader, user);
        return client;
    }
}
