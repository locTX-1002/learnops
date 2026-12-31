using System.Buffers.Text;
using System.Net;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.Extensions.Options;
using MimeKit;

namespace LearnOps.Api.Tests;

// ADR-0007: chưa có tên miền riêng thì gửi qua Gmail API.
public sealed class GmailEmailSenderTests
{
    private const string Token = """{"access_token":"at-1","expires_in":3600}""";
    private static readonly EmailMessage Message = new("a@learnops.test", "Mã xác minh của bạn", "chữ", "<p>html</p>");

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Gui_dung_nguoi_nhan_tieu_de_va_hai_ban_noi_dung()
    {
        var google = new FakeGoogle((200, Token), (200, """{"id":"1"}"""));

        await google.CreateSender().SendAsync(Message, "outbox/1", Ct);

        Assert.Equal(
            ["https://oauth2.googleapis.com/token", "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"],
            google.Calls.Select(call => call.Url));
        Assert.Equal("grant_type=refresh_token&client_id=id&client_secret=secret&refresh_token=rt", google.Calls[0].Body);
        Assert.Equal("Bearer at-1", google.Calls[1].Authorization);
        using var body = JsonDocument.Parse(google.Calls[1].Body);
        using var stream = new MemoryStream(Base64Url.DecodeFromChars(body.RootElement.GetProperty("raw").GetString()));
        using var mail = await MimeMessage.LoadAsync(stream, Ct);
        Assert.Equal("a@learnops.test", Assert.Single(mail.To.Mailboxes).Address);
        Assert.Equal("gui@learnops.test", Assert.Single(mail.From.Mailboxes).Address);
        Assert.Equal("Mã xác minh của bạn", mail.Subject);
        Assert.Equal("chữ", mail.TextBody!.Trim());
        Assert.Equal("<p>html</p>", mail.HtmlBody!.Trim());
    }

    [Fact]
    public async Task Dung_lai_token_con_han_va_lay_token_moi_khi_sap_het()
    {
        var time = new FakeTimeProvider(DateTimeOffset.UnixEpoch);
        var google = new FakeGoogle((200, Token), (200, "{}"), (200, "{}"), (200, """{"access_token":"at-2","expires_in":3600}"""), (200, "{}"));
        using var sender = google.CreateSender(time);

        await sender.SendAsync(Message, "outbox/1", Ct);
        time.Advance(TimeSpan.FromMinutes(58));
        await sender.SendAsync(Message, "outbox/2", Ct);
        time.Advance(TimeSpan.FromMinutes(1.5));
        await sender.SendAsync(Message, "outbox/3", Ct);

        Assert.Equal([null, "Bearer at-1", "Bearer at-1", null, "Bearer at-2"], google.Calls.Select(call => call.Authorization));
    }

    [Fact]
    public async Task Token_bi_tu_choi_thi_lay_moi_va_gui_lai_dung_mot_lan()
    {
        var google = new FakeGoogle((200, Token), (401, "{}"), (200, """{"access_token":"at-2","expires_in":3600}"""), (401, "{}"));

        var error = await Assert.ThrowsAsync<EmailSendException>(() => google.CreateSender().SendAsync(Message, "outbox/1", Ct));

        Assert.True(error.AccessDenied);
        Assert.Equal(4, google.Calls.Count);
        Assert.Equal("Bearer at-2", google.Calls[3].Authorization);
    }

    [Theory]
    [InlineData(400, """{"error":"invalid_grant","error_description":"a@learnops.test"}""", "gmail token 400 invalid_grant", true)]
    [InlineData(401, """{"error":"invalid_client"}""", "gmail token 401 invalid_client", true)]
    [InlineData(503, "<html>", "gmail token 503", false)]
    [InlineData(200, "[]", "gmail token invalid response", false)]
    public async Task Khong_lay_duoc_token_thi_chi_giu_ma_loi(int status, string body, string reason, bool accessDenied)
    {
        var error = await Assert.ThrowsAsync<EmailSendException>(
            () => new FakeGoogle((status, body)).CreateSender().SendAsync(Message, "outbox/1", Ct));

        Assert.Equal((reason, false, accessDenied), (error.Reason, error.QuotaExceeded, error.AccessDenied));
    }

    [Theory]
    [InlineData(429, "rateLimitExceeded", "gmail 429 rateLimitExceeded", false, false)]
    [InlineData(403, "userRateLimitExceeded", "gmail 403 userRateLimitExceeded", false, false)]
    [InlineData(403, "dailyLimitExceeded", "gmail 403 dailyLimitExceeded", true, false)]
    [InlineData(403, "insufficientPermissions", "gmail 403 insufficientPermissions", false, true)]
    [InlineData(400, "a@learnops.test", "gmail 400", false, false)]
    public async Task Gmail_loi_thi_chi_giu_ma_loi(int status, string code, string reason, bool quota, bool accessDenied)
    {
        var body = $$$"""{"error":{"code":{{{status}}},"message":"a@learnops.test","errors":[{"reason":"{{{code}}}"}]}}""";

        var error = await Assert.ThrowsAsync<EmailSendException>(
            () => new FakeGoogle((200, Token), (status, body)).CreateSender().SendAsync(Message, "outbox/1", Ct));

        Assert.Equal((reason, quota, accessDenied), (error.Reason, error.QuotaExceeded, error.AccessDenied));
    }

    private sealed class FakeGoogle(params (int Status, string Body)[] replies) : HttpMessageHandler
    {
        public List<(string Url, string? Authorization, string Body)> Calls { get; } = [];

        public GmailEmailSender CreateSender(TimeProvider? time = null) => new(
            new HttpClient(this),
            Options.Create(new EmailOptions
            {
                From = "LearnOps <gui@learnops.test>",
                GmailClientId = "id",
                GmailClientSecret = "secret",
                GmailRefreshToken = "rt",
            }),
            time ?? TimeProvider.System);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var (status, body) = replies[Calls.Count];
            Calls.Add((
                request.RequestUri!.ToString(),
                request.Headers.Authorization?.ToString(),
                await request.Content!.ReadAsStringAsync(cancellationToken)));
            return new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(body) };
        }
    }
}
