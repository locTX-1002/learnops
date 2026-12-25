using System.Net;

namespace LearnOps.Api.Tests;

// NFR-02, BR-47, TC-99: 60 lần tạo/sửa mỗi phút mỗi người dùng.
public sealed class WriteRateLimitTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TC99_Lan_ghi_thu_61_tra_429_con_doc_va_nguoi_khac_khong_bi_anh_huong()
    {
        // Đổi giới hạn 60 lần ghi/phút hoặc header Retry-After trong WriteRateLimit thì đỏ.
        // Vế "sau thời gian chờ gọi lại được" của TC-99 chưa kiểm: bộ đếm chạy theo giờ thật 1 phút.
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

    private HttpClient ClientFor(string user)
    {
        var client = factory.CreateBffClient();
        client.DefaultRequestHeaders.Add(ApiFactory.UserHeader, user);
        return client;
    }
}
