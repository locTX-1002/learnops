using System.Net;
using System.Text;
using LearnOps.Api.Modules.Ai;

namespace LearnOps.Api.Tests;

// Dạng dữ liệu thật giữa API và dịch vụ AI (Python, snake_case): FR-08, BR-12.
public sealed class AiServiceClientTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Doc_dung_so_token_dich_vu_AI_tra_ve()
    {
        // Trường này từng bị đọc thành 0 nên sinh câu hỏi không trừ hạn mức.
        const string body = """
            {"questions":[{"question":"Q","answer":"A","citation":"C"}],"usage":{"input_tokens":120,"output_tokens":80},"model":"m"}
            """;

        var result = await Client(HttpStatusCode.OK, body).GenerateQuizAsync("ghi chú", 3, null, Ct);

        Assert.Equal(200, result.Usage.TotalTokens);
        Assert.Equal("Q", Assert.Single(result.Questions).Question);
    }

    [Theory]
    [InlineData("không phải JSON")]
    [InlineData("{}")]
    [InlineData("""{"questions":[],"usage":{"input_tokens":1,"output_tokens":1},"model":"m"}""")]
    public async Task Cau_tra_loi_hong_thi_bao_loi_de_lan_sinh_thanh_that_bai(string body)
    {
        var error = await Assert.ThrowsAsync<AiUpstreamException>(
            () => Client(HttpStatusCode.OK, body).GenerateQuizAsync("ghi chú", 3, null, Ct));

        Assert.False(error.IsRateLimited);
    }

    [Fact]
    public async Task Tro_chuyen_gap_429_thi_nem_loi_het_han_muc_he_thong()
    {
        var error = await Assert.ThrowsAsync<AiUpstreamException>(
            () => Client(HttpStatusCode.TooManyRequests, "{}").OpenChatStreamAsync("hỏi", null, "explain", null, Ct));

        Assert.True(error.IsRateLimited);
    }

    [Theory]
    [InlineData("data: {\"delta\":\"abc\"}\n\nevent: usage\ndata: {\"input_tokens\":30,\"output_tokens\":12}\n\ndata: [DONE]\n\n", 42, false)]
    [InlineData("data: {\"delta\":\"abc\"}\n\n", 105, false)] // bị ngắt: 100 vào + ước lượng 15 ký tự
    [InlineData("event: error\ndata: {\"error\":\"ai_unavailable\"}\n\n", 0, false)]
    [InlineData("event: error\ndata: {\"error\":\"ai_rate_limited\"}\n\n", 0, true)]
    public async Task Dong_chu_tru_dung_token_va_khong_gui_su_kien_usage_cho_trinh_duyet(string sse, int tokens, bool rateLimited)
    {
        using var source = new MemoryStream(Encoding.UTF8.GetBytes(sse));
        using var target = new MemoryStream();
        var relay = new AiChatRelay();

        await relay.CopyAsync(source, target, Ct);

        Assert.Equal((tokens, rateLimited), (relay.TokensToCharge(estimatedInput: 100), relay.RateLimited));
        Assert.Equal(sse.Replace("event: usage\ndata: {\"input_tokens\":30,\"output_tokens\":12}\n\n", ""), Encoding.UTF8.GetString(target.ToArray()));
    }

    [Fact]
    public async Task So_token_bi_hong_thi_van_chuyen_het_cau_tra_loi_va_tru_theo_uoc_luong()
    {
        using var source = new MemoryStream(Encoding.UTF8.GetBytes(
            "data: {\"delta\":\"abc\"}\n\nevent: usage\ndata: {hỏng\n\ndata: [DONE]\n\n"));
        using var target = new MemoryStream();
        var relay = new AiChatRelay();

        await relay.CopyAsync(source, target, Ct);

        Assert.Equal(105, relay.TokensToCharge(estimatedInput: 100));
        Assert.Equal("data: {\"delta\":\"abc\"}\n\ndata: [DONE]\n\n", Encoding.UTF8.GetString(target.ToArray()));
    }

    private static HttpAiServiceClient Client(HttpStatusCode status, string body) => new(
        new HttpClient(new StubHandler(status, body)),
        new AiOptions { ServiceUrl = "http://ai.test", InternalApiKey = "khoa-thu" });

    private sealed class StubHandler(HttpStatusCode status, string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
    }
}
