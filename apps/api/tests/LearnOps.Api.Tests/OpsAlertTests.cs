using System.Globalization;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Ops;
using LearnOps.Job;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LearnOps.Api.Tests;

// NFR-10, ADR-0006: TC-128, TC-135 và các mốc cảnh báo, chạy qua host thật của job và API.
public sealed class OpsAlertTests(CleanupJobTests.JobDatabase database) : IClassFixture<CleanupJobTests.JobDatabase>, IAsyncLifetime
{
    private const string Recipient = "van-hanh@learnops.test";

    // 10:00 UTC = 17:00 giờ Việt Nam; ngày Việt Nam kết thúc lúc 17:00 UTC.
    private static readonly DateTimeOffset Now = new(2026, 12, 27, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset VietnamMidnight = new(2026, 12, 27, 17, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _time = new(Now);
    private readonly Sender _sender = new();
    private readonly LogCollector _logs = new();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => await ExecuteAsync("DELETE FROM email_outbox; DELETE FROM job_runs");

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    [Fact]
    public async Task TC128_Sao_luu_loi_lan_hai_va_DB_72_phan_tram_chi_mot_email_neu_ca_hai()
    {
        var limit = await DatabaseSizeAsync() * 100 / 72;
        await AddRunAsync(JobKind.Backup, Now.AddDays(-1), succeeded: false);

        // Lần đầu DB chưa đầy để thấy: một lần sao lưu lỗi thì chưa báo.
        Assert.True(await RunJobAsync());
        Assert.Empty(_sender.Sent);

        await AddRunAsync(JobKind.Backup, Now, succeeded: false);
        _time.Advance(TimeSpan.FromHours(1));
        Assert.True(await RunJobAsync(databaseLimit: limit));

        var email = Assert.Single(_sender.Sent);
        Assert.Equal(Recipient, email.To);
        Assert.Contains("Sao lưu lỗi 2 lần liên tiếp", email.Text, StringComparison.Ordinal);
        Assert.Matches("đã dùng 7[1-3]% dung lượng", email.Text);

        _time.Advance(TimeSpan.FromHours(1));
        Assert.True(await RunJobAsync(databaseLimit: limit));
        Assert.Single(_sender.Sent);
    }

    [Fact]
    public async Task TC135_Job_ngung_4_gio_thi_API_bao_mot_lan_va_trong_mot_gio_khong_kiem_lai()
    {
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-4));
        await AddRunAsync(JobKind.Backup, Now.AddHours(-20));
        await using var api = CreateApi();
        using var client = CreateClient(api);

        await client.GetAsync("/test/ok", Ct);
        var alert = await WaitForAlertAsync();
        Assert.Equal([new OpsIssue(OpsIssueKind.JobStopped, 4)], Issues(alert));

        // Xóa dấu "đã báo" để mọi lần kiểm thêm đều để lại email mới mang đúng giờ kiểm.
        await ExecuteAsync("DELETE FROM email_outbox");
        _time.SetUtcNow(Now.AddMinutes(59));
        await client.GetAsync("/test/ok", Ct);
        _time.SetUtcNow(Now.AddHours(1));
        await client.GetAsync("/test/ok", Ct);

        Assert.Equal(Now.AddHours(1), (await WaitForAlertAsync()).CreatedAt);
    }

    [Fact]
    public async Task Health_va_request_sai_khoa_khong_lam_API_kiem()
    {
        // ApiFactory không chạy phần kiểm ở nền nên tín hiệu nằm lại, đọc thẳng được mà không phải chờ.
        await using var api = new ApiFactory();
        using var stranger = api.CreateClient();
        using var client = api.CreateBffClient();
        var signal = api.Services.GetRequiredService<OpsCheckTrigger>().WaitAsync(Ct).AsTask();

        await client.GetAsync(InternalKeyMiddleware.HealthPath, Ct);
        await stranger.GetAsync("/test/ok", Ct);
        Assert.False(signal.IsCompleted);

        await client.GetAsync("/test/ok", Ct);
        await signal.WaitAsync(TimeSpan.FromSeconds(10), Ct);
    }

    // DB của lớp này chỉ chạy roles.sql rồi migration, không chạy lại roles.sql, nên kiểm đúng phần thu quyền trong migration.
    [Theory]
    [InlineData("learnops_api", "INSERT INTO job_runs (id, job, started_at, finished_at, succeeded) VALUES (gen_random_uuid(), 'cleanup', now(), now(), true)")]
    [InlineData("learnops_api", "DELETE FROM job_runs")]
    [InlineData("learnops_api", "UPDATE job_runs SET succeeded = true")]
    [InlineData("learnops_job", "UPDATE job_runs SET succeeded = true")]
    public async Task TC209_Migration_tu_thu_quyen_sua_job_runs(string role, string sql)
    {
        var error = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(sql, role));

        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    [Theory]
    [InlineData(-1, false)]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public async Task Moc_3_gio_khong_chay(int secondsPast, bool alerted)
    {
        await AddRunAsync(JobKind.Cleanup, Now - TimeSpan.FromHours(3) - TimeSpan.FromSeconds(secondsPast));

        Assert.Equal(alerted, await CheckFromApiAsync());
    }

    [Theory]
    [InlineData(-1, false)]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public async Task Moc_36_gio_sao_luu(int secondsPast, bool alerted)
    {
        await AddRunAsync(JobKind.Backup, Now - TimeSpan.FromHours(36) - TimeSpan.FromSeconds(secondsPast));
        await AddRunAsync(JobKind.Backup, Now.AddHours(-1), succeeded: false);

        Assert.Equal(alerted, await CheckFromApiAsync());
    }

    [Fact]
    public async Task Sao_luu_chua_lan_nao_thanh_cong_thi_tinh_tu_lan_chay_dau()
    {
        await AddRunAsync(JobKind.Backup, Now.AddHours(-37), succeeded: false);

        Assert.True(await CheckFromApiAsync());
    }

    [Fact]
    public async Task Chua_tung_chay_job_hay_sao_luu_thi_API_khong_bao()
    {
        Assert.False(await CheckFromApiAsync());
        Assert.Empty(await AlertsAsync());
    }

    [Theory]
    [InlineData(true, false, false)]
    [InlineData(false, true, false)]
    [InlineData(false, false, true)]
    public async Task Chi_bao_khi_hai_lan_gan_nhat_deu_loi(bool previousSucceeded, bool latestSucceeded, bool alerted)
    {
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-3), succeeded: false);
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-2), previousSucceeded);
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-1), latestSucceeded);

        Assert.Equal(alerted, await CheckFromApiAsync());
    }

    [Fact]
    public async Task Job_loi_lan_hai_thi_bao_ngay_trong_lan_chay_do_va_ghi_ten_buoc()
    {
        Assert.False(await RunJobAsync(configure: AddBrokenStep));
        Assert.Empty(_sender.Sent);
        _time.Advance(TimeSpan.FromHours(1));
        Assert.False(await RunJobAsync(configure: AddBrokenStep));

        Assert.Contains("Job nền lỗi 2 lần liên tiếp", Assert.Single(_sender.Sent).Text, StringComparison.Ordinal);
        await using var db = database.CreateContext();
        var runs = await db.JobRuns.AsNoTracking().OrderBy(x => x.FinishedAt).ToListAsync(Ct);
        Assert.Equal([Now, Now.AddHours(1)], runs.Select(x => x.FinishedAt));
        Assert.All(runs, run => Assert.Equal((JobKind.Cleanup, false, "bước hỏng"), (run.Job, run.Succeeded, run.FailedSteps)));
    }

    [Fact]
    public async Task Chay_xong_thi_ghi_mot_dong_thanh_cong()
    {
        Assert.True(await RunJobAsync());

        await using var db = database.CreateContext();
        var run = await db.JobRuns.AsNoTracking().SingleAsync(Ct);
        Assert.Equal((JobKind.Cleanup, true, null), (run.Job, run.Succeeded, run.FailedSteps));
        Assert.Empty(_sender.Sent);
    }

    [Theory]
    [InlineData(69, false)]
    [InlineData(70, false)]
    [InlineData(71, true)]
    public async Task Moc_70_phan_tram_email_ngay(int sent, bool alerted)
    {
        await AddEmailsAsync(sent, EmailStatus.Sent, sentAt: Now.AddHours(-1));

        Assert.True(await RunJobAsync());

        Assert.Equal(alerted, _sender.Sent.Exists(email => email.Text.Contains("71% số email được phép trong ngày", StringComparison.Ordinal)));
        Assert.Equal(alerted ? 1 : 0, _sender.Sent.Count);
    }

    [Theory]
    [InlineData(2_100, false)]
    [InlineData(2_130, true)]
    public async Task Moc_70_phan_tram_email_thang(int sent, bool alerted)
    {
        await AddEmailsAsync(sent, EmailStatus.Sent, sentAt: Now.AddDays(-2));

        Assert.True(await RunJobAsync());

        Assert.Equal(alerted, _sender.Sent.Exists(email => email.Text.Contains("71% số email được phép trong tháng", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task TC207_Email_gui_loi_chi_bao_trong_mot_email_gop_hom_sau_khong_nhac_lai()
    {
        await AddEmailsAsync(2, EmailStatus.Failed);

        await RunJobAsync();
        Assert.Contains("2 email gửi lỗi", Assert.Single(_sender.Sent).Text, StringComparison.Ordinal);

        _time.Advance(TimeSpan.FromDays(1));
        await RunJobAsync();
        Assert.Single(_sender.Sent);

        await AddEmailsAsync(1, EmailStatus.Failed);
        await RunJobAsync();
        Assert.Contains("1 email gửi lỗi", _sender.Sent[^1].Text, StringComparison.Ordinal);
        Assert.Equal(2, _sender.Sent.Count);
    }

    [Theory]
    [InlineData(-1, false)]
    [InlineData(0, true)]
    [InlineData(1, true)]
    public async Task Email_gop_tinh_ngay_theo_gio_Viet_Nam(int secondsAfterMidnight, bool sentAgain)
    {
        await AddRunAsync(JobKind.Backup, Now.AddHours(-2), succeeded: false);
        await AddRunAsync(JobKind.Backup, Now.AddHours(-1), succeeded: false);
        await RunJobAsync();
        Assert.Single(_sender.Sent);

        _time.SetUtcNow(VietnamMidnight.AddSeconds(secondsAfterMidnight));
        await RunJobAsync();

        Assert.Equal(sentAgain ? 2 : 1, _sender.Sent.Count);
    }

    [Fact]
    public async Task TC206_Viec_khan_gui_ngay_du_da_co_email_gop_va_moi_loai_mot_lan_moi_ngay()
    {
        await AddRunAsync(JobKind.Backup, Now.AddHours(-30), succeeded: true);
        await AddRunAsync(JobKind.Backup, Now.AddHours(-2), succeeded: false);
        await AddRunAsync(JobKind.Backup, Now.AddHours(-1), succeeded: false);
        await RunJobAsync();
        Assert.Single(_sender.Sent);

        // 6 giờ 30 sau: job ngừng quá 3 giờ và bản sao lưu đã 36 giờ 30, vẫn trong cùng ngày Việt Nam.
        _time.SetUtcNow(Now.AddHours(6.5));
        Assert.True(await CheckFromApiAsync());
        Assert.False(await CheckFromApiAsync());

        var alerts = await AlertsAsync();
        Assert.Equal(2, alerts.Count);
        Assert.Equal([OpsIssueKind.JobStopped, OpsIssueKind.BackupStale], Issues(alerts[1]).Select(issue => issue.Kind));
    }

    [Fact]
    public async Task Viec_khan_bao_truoc_khong_chan_email_gop()
    {
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-4));
        Assert.True(await CheckFromApiAsync());

        await AddEmailsAsync(1, EmailStatus.Failed);
        await RunJobAsync();

        Assert.Equal([OpsIssueKind.EmailsFailed], Issues((await AlertsAsync())[1]).Select(issue => issue.Kind));
    }

    [Fact]
    public async Task TC208_API_va_job_kiem_cung_luc_chi_xep_mot_email()
    {
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-2), succeeded: false);
        await AddRunAsync(JobKind.Cleanup, Now.AddHours(-1), succeeded: false);

        // Giữ khóa cho tới khi mọi bên đều đã chờ, để chúng chắc chắn tranh nhau.
        await using var source = NpgsqlDataSource.Create(database.For("learnops_api"));
        await using var connection = await source.OpenConnectionAsync(Ct);
        await using var transaction = await connection.BeginTransactionAsync(Ct);
        await using (var hold = new NpgsqlCommand($"SELECT pg_advisory_xact_lock({0x4C4F_4F50_5341_4C52})", connection, transaction))
        {
            await hold.ExecuteNonQueryAsync(Ct);
        }

        var checks = Enumerable.Range(0, 4).Select(i => i % 2 == 0 ? CheckFromApiAsync() : CheckFromJobAsync()).ToList();
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (await ScalarAsync("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())") < 4)
        {
            Assert.True(DateTime.UtcNow < deadline, "Không thấy đủ 4 bên chờ khóa.");
            await Task.Delay(10, Ct);
        }

        await transaction.CommitAsync(Ct);
        var queued = await Task.WhenAll(checks);

        Assert.Equal(1, queued.Count(x => x));
        Assert.Single(await AlertsAsync());
    }

    [Fact]
    public async Task Canh_bao_gui_khong_duoc_vi_sai_khoa_thi_job_bao_do()
    {
        await AddEmailsAsync(1, EmailStatus.Failed);
        _sender.Error = new EmailSendException("resend 401 missing_api_key", accessDenied: true);

        Assert.False(await RunJobAsync());
    }

    [Theory]
    [InlineData(-1, true)]
    [InlineData(0, true)]
    [InlineData(1, false)]
    public async Task TC209_Ket_qua_chay_job_giu_32_ngay(int secondsPast, bool kept)
    {
        var old = Now - TimeSpan.FromDays(32) - TimeSpan.FromSeconds(secondsPast);
        await AddRunAsync(JobKind.Cleanup, old);

        await RunJobAsync();

        await using var db = database.CreateContext();
        Assert.Equal(kept, await db.JobRuns.AnyAsync(x => x.FinishedAt == old, Ct));
    }

    [Theory]
    [InlineData("OPS_ALERT_EMAIL", "")]
    [InlineData("OPS_ALERT_EMAIL", "khong-phai-email")]
    [InlineData("OPS_DATABASE_LIMIT_BYTES", "0")]
    [InlineData("OPS_DATABASE_LIMIT_BYTES", "1GB")]
    public void Cau_hinh_sai_thi_job_khong_khoi_dong_va_khong_in_gia_tri(string name, string value)
    {
        var error = Assert.Throws<OptionsValidationException>(() => BuildJob(
            configure: builder => builder.Configuration.AddInMemoryCollection([new(name, value)])));

        Assert.Contains(name, error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("khong-phai-email", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Log_khong_chua_dia_chi_nhan_canh_bao()
    {
        await AddEmailsAsync(1, EmailStatus.Failed);
        await RunJobAsync();

        Assert.Contains(_logs.Lines, line => line.Contains("Xếp email cảnh báo vận hành", StringComparison.Ordinal));
        LogCollector.AssertDoesNotContain(_logs.Lines, StringComparison.OrdinalIgnoreCase, Recipient);
    }

    [Theory]
    [InlineData(JobKind.Cleanup, OpsIssueKind.JobFailing)]
    [InlineData(JobKind.Backup, OpsIssueKind.BackupFailing)]
    public async Task Loi_cua_job_nao_bao_dung_job_do(JobKind job, OpsIssueKind expected)
    {
        await AddRunAsync(job, Now.AddHours(-2), succeeded: false);
        await AddRunAsync(job, Now.AddHours(-1), succeeded: false);

        await CheckFromApiAsync();

        Assert.Equal([new OpsIssue(expected, 2)], Issues(Assert.Single(await AlertsAsync())));
    }

    [Fact]
    public async Task Loai_van_de_nao_cung_co_noi_dung()
    {
        var kinds = Enum.GetValues<OpsIssueKind>();
        var payload = System.Text.Json.JsonSerializer.Serialize(
            OpsAlertPayload.From(kinds.Select(kind => new OpsIssue(kind, 5))), System.Text.Json.JsonSerializerOptions.Web);

        var content = await new OpsAlertEmail().ComposeAsync(
            new QueuedEmail(Guid.NewGuid(), EmailKind.OpsAlert, Recipient, null, null, payload, UiLanguage.Vi, Now), Ct);

        Assert.Equal(kinds.Length + 1, content.Paragraphs.Distinct().Count());
        Assert.Contains(kinds.Length.ToString(CultureInfo.InvariantCulture), content.Subject, StringComparison.Ordinal);
    }

    [Fact]
    public void Ten_buoc_loi_qua_dai_thi_cat_va_dong_ho_lui_thi_khong_ghi_dong_vo_ly()
    {
        var run = JobRun.Finish(JobKind.Cleanup, Now, Now.AddSeconds(-5), [new string('a', 600)]);

        Assert.Equal((500, Now, false), (run.FailedSteps!.Length, run.FinishedAt, run.Succeeded));
    }

    private static void AddBrokenStep(HostApplicationBuilder builder) => builder.Services.AddScoped<ICleanupStep, BrokenStep>();

    private static List<OpsIssue> Issues(OutboxEmail email) => [.. OpsAlertPayload.Read(email.Payload).Issues];

    private IHost BuildJob(long? databaseLimit = null, Action<HostApplicationBuilder>? configure = null) =>
        JobHost.Build([], builder =>
        {
            builder.Configuration.AddInMemoryCollection(JobSettings.For(database.For("learnops_job")));
            builder.Configuration.AddInMemoryCollection(
                [new("OPS_DATABASE_LIMIT_BYTES", databaseLimit?.ToString(CultureInfo.InvariantCulture))]);
            builder.Services.AddSingleton<TimeProvider>(_time);
            builder.Services.AddSingleton<IEmailSender>(_sender);
            builder.Logging.AddProvider(_logs);
            configure?.Invoke(builder);
        });

    private async Task<bool> RunJobAsync(long? databaseLimit = null, Action<HostApplicationBuilder>? configure = null)
    {
        using var host = BuildJob(databaseLimit, configure);
        return await host.Services.GetRequiredService<JobRunner>().RunAsync(Ct);
    }

    private async Task<bool> CheckFromJobAsync()
    {
        using var host = BuildJob();
        await using var scope = host.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<OpsAlertService>().CheckFromJobAsync(Ct);
    }

    /// <summary>Gọi thẳng phần kiểm của API, bằng đúng user DB của API.</summary>
    private async Task<bool> CheckFromApiAsync()
    {
        await using var db = database.CreateContext();
        var options = Options.Create(new OpsAlertOptions { Recipient = Recipient, DatabaseLimitBytes = 1 });
        using var loggers = LoggerFactory.Create(_ => { });
        return await new OpsAlertService(db, new EmailOutbox(db, _time), options, _time, loggers.CreateLogger<OpsAlertService>())
            .CheckFromApiAsync(Ct);
    }

    private WebApplicationFactory<Program> CreateApi() => new ApiFactory().WithWebHostBuilder(builder =>
    {
        builder.UseSetting("ConnectionStrings:Api", database.For("learnops_api"));
        builder.ConfigureServices(services =>
        {
            services.AddSingleton<TimeProvider>(_time);
            services.AddHostedService<OpsCheckWorker>();
        });
    });

    private static HttpClient CreateClient(WebApplicationFactory<Program> api)
    {
        var client = api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        return client;
    }

    private async Task<OutboxEmail> WaitForAlertAsync()
    {
        for (var i = 0; i < 1000; i++)
        {
            if (await AlertsAsync() is [var alert, ..])
            {
                return alert;
            }

            await Task.Delay(10, Ct);
        }

        throw new TimeoutException("API không xếp email cảnh báo.");
    }

    private async Task<List<OutboxEmail>> AlertsAsync()
    {
        await using var db = database.CreateContext();
        return await db.EmailOutbox.AsNoTracking().Where(x => x.Kind == EmailKind.OpsAlert)
            .OrderBy(x => x.CreatedAt).ThenBy(x => x.Id).ToListAsync(Ct);
    }

    private Task AddRunAsync(JobKind job, DateTimeOffset finishedAt, bool succeeded = true) => ExecuteAsync(string.Create(
        CultureInfo.InvariantCulture,
        $"INSERT INTO job_runs (id, job, started_at, finished_at, succeeded, failed_steps) VALUES (gen_random_uuid(), '{(job == JobKind.Cleanup ? "cleanup" : "backup")}', '{finishedAt:O}', '{finishedAt:O}', {succeeded}, {(succeeded ? "NULL" : "'x'")})"));

    private async Task AddEmailsAsync(int count, EmailStatus status, DateTimeOffset? sentAt = null)
    {
        var now = _time.GetUtcNow();
        await using var db = database.CreateContext();
        db.EmailOutbox.AddRange(Enumerable.Range(0, count).Select(_ => new OutboxEmail
        {
            Kind = EmailKind.TokenReuseAlert,
            ToEmail = "bi-mat@learnops.test",
            Language = UiLanguage.Vi,
            Priority = 2,
            Status = status,
            SentAt = sentAt,
            ScheduledFor = sentAt ?? now,
            ExpiresAt = now.AddDays(7),
            CreatedAt = sentAt ?? now,
        }));
        await db.SaveChangesAsync(Ct);
    }

    private Task<long> DatabaseSizeAsync() => ScalarAsync("SELECT pg_database_size(current_database())");

    private async Task ExecuteAsync(string sql, string role = "learnops_job")
    {
        await using var source = NpgsqlDataSource.Create(database.For(role));
        await using var command = source.CreateCommand(sql);
        await command.ExecuteNonQueryAsync(Ct);
    }

    private async Task<long> ScalarAsync(string sql)
    {
        await using var source = NpgsqlDataSource.Create(database.For("learnops_job"));
        await using var command = source.CreateCommand(sql);
        return (long)(await command.ExecuteScalarAsync(Ct))!;
    }

    private sealed class BrokenStep : ICleanupStep
    {
        public string Name => "bước hỏng";

        public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("hỏng có chủ ý");
    }

    private sealed class Sender : IEmailSender
    {
        public List<EmailMessage> Sent { get; } = [];

        public Exception? Error { get; set; }

        public Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
        {
            if (Error is not null)
            {
                throw Error;
            }

            Sent.Add(message);
            return Task.CompletedTask;
        }
    }
}
