using System.Net;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// ADR-0007: đổi nhà cung cấp và người gửi chỉ bằng cấu hình.
public sealed class EmailSenderTests
{
    private static readonly EmailMessage Message = new("a@learnops.test", "Chào", "chữ", "<p>html</p>");

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Resend_nhan_dung_noi_dung_khoa_va_nguoi_gui()
    {
        var server = new FakeResend(HttpStatusCode.OK, """{"id":"1"}""");

        await server.CreateSender().SendAsync(Message, "outbox/1", Ct);

        Assert.Equal("https://api.resend.com/emails", server.Request!.RequestUri!.ToString());
        Assert.Equal("Bearer re_test", server.Request.Headers.Authorization!.ToString());
        Assert.Equal("outbox/1", Assert.Single(server.Request.Headers.GetValues("Idempotency-Key")));
        using var body = JsonDocument.Parse(server.Body!);
        Assert.Equal("LearnOps <no-reply@learnops.test>", body.RootElement.GetProperty("from").GetString());
        Assert.Equal("a@learnops.test", body.RootElement.GetProperty("to")[0].GetString());
        Assert.Equal("Chào", body.RootElement.GetProperty("subject").GetString());
        Assert.Equal("chữ", body.RootElement.GetProperty("text").GetString());
        Assert.Equal("<p>html</p>", body.RootElement.GetProperty("html").GetString());
    }

    [Theory]
    [InlineData(429, """{"name":"daily_quota_exceeded","message":"x"}""", "resend 429 daily_quota_exceeded", true)]
    [InlineData(429, """{"name":"monthly_quota_exceeded","message":"x"}""", "resend 429 monthly_quota_exceeded", true)]
    [InlineData(429, """{"name":"rate_limit_exceeded","message":"x"}""", "resend 429 rate_limit_exceeded", false)]
    [InlineData(422, """{"name":"validation_error","message":"a@learnops.test sai"}""", "resend 422 validation_error", false)]
    [InlineData(422, """{"name":"a@learnops.test"}""", "resend 422", false)]
    [InlineData(502, "<html>Bad gateway</html>", "resend 502", false)]
    [InlineData(500, "[]", "resend 500", false)]
    [InlineData(401, """{"name":"missing_api_key","message":"x"}""", "resend 401 missing_api_key", false, true)]
    [InlineData(403, """{"name":"invalid_api_key","message":"x"}""", "resend 403 invalid_api_key", false, true)]
    public async Task Resend_loi_thi_chi_giu_ma_loi(int status, string body, string reason, bool quota, bool accessDenied = false)
    {
        var sender = new FakeResend((HttpStatusCode)status, body).CreateSender();

        var error = await Assert.ThrowsAsync<EmailSendException>(() => sender.SendAsync(Message, "outbox/1", Ct));

        Assert.Equal((reason, quota, accessDenied), (error.Reason, error.QuotaExceeded, error.AccessDenied));
    }

    [Theory]
    [InlineData("", "from", "EMAIL_PROVIDER")]
    [InlineData("resend", "from", "RESEND_API_KEY")]
    [InlineData("gmail", "from", "GMAIL_REFRESH_TOKEN")]
    [InlineData("smtp", "from", "SMTP_HOST")]
    [InlineData("smtp", "", "EMAIL_FROM")]
    public void Cau_hinh_thieu_thi_bao_ten_bien(string provider, string from, string name)
    {
        var options = new EmailOptions { Provider = provider, From = from.Length == 0 ? "" : "LearnOps <no-reply@learnops.test>" };

        Assert.Contains(name, options.FindError(), StringComparison.Ordinal);
    }

    [Fact]
    public void Khong_cho_gui_mat_khau_SMTP_khong_ma_hoa()
    {
        var options = new EmailOptions
        {
            Provider = "smtp",
            From = "a@learnops.test",
            SmtpHost = "smtp.test",
            SmtpPort = 25,
            SmtpSecurity = "none",
            SmtpUsername = "a",
        };

        Assert.Contains("SMTP_SECURITY", options.FindError(), StringComparison.Ordinal);
    }

    private sealed class FakeResend(HttpStatusCode status, string response) : HttpMessageHandler
    {
        public HttpRequestMessage? Request { get; private set; }

        public string? Body { get; private set; }

        public ResendEmailSender CreateSender() => new(
            new HttpClient(this) { BaseAddress = ResendEmailSender.BaseAddress },
            Options.Create(new EmailOptions { From = "LearnOps <no-reply@learnops.test>", ResendApiKey = "re_test" }));

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Request = request;
            Body = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(status) { Content = new StringContent(response) };
        }
    }
}
