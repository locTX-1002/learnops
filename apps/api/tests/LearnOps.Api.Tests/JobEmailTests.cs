using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Job;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LearnOps.Api.Tests;

// ADR-0006, BR-29, BR-36: TC-105, TC-138, TC-139, TC-141, TC-142, TC-143 chạy qua host thật của job.
public sealed class JobEmailTests(CleanupJobTests.JobDatabase database) : IClassFixture<CleanupJobTests.JobDatabase>, IAsyncLifetime
{
    private static readonly DateTimeOffset Now = new(2026, 12, 26, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset Tomorrow = new(2026, 12, 27, 0, 0, 0, TimeSpan.Zero);

    private const string OpsRecipient = "van-hanh@learnops.test";

    private readonly MutableTime _time = new() { Now = Now };
    private readonly RecordingSender _jobSender = new();
    private readonly RecordingSender _apiSender = new();
    private readonly LogCollector _logs = new();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // Hạn mức và hàng đợi tính trên cả bảng, nên mỗi ca bắt đầu từ bảng trống.
    public async ValueTask InitializeAsync() => await ExecuteAsync("DELETE FROM email_outbox; DELETE FROM job_runs");

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    [Fact]
    public async Task TC105_Email_dat_lai_mat_khau_qua_han_thanh_expired_va_khong_gui()
    {
        var id = await AddEmailAsync(EmailKind.ResetPassword, e => e.ContentSealed = [1, 2, 3], expiresAt: Now.AddMinutes(-1));

        Assert.True(await RunJobAsync());

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Expired, 0), (email.Status, email.Attempts));
        Assert.Null(email.ContentSealed);
        Assert.Empty(_jobSender.Sent);
    }

    [Fact]
    public async Task TC138_Thong_bao_doi_sang_ngay_moi_duoc_job_gui_va_API_khong_gui_lai()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, e =>
        {
            e.Status = EmailStatus.Deferred;
            e.ScheduledFor = Tomorrow;
        });

        await RunJobAsync();
        Assert.Empty(_jobSender.Sent);

        _time.Now = Tomorrow;
        Assert.True(await RunJobAsync());
        await RunApiAsync();

        Assert.Equal($"outbox/{id}", Assert.Single(_jobSender.Sent).Key);
        Assert.Empty(_apiSender.Sent);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sent, 1, Tomorrow), (email.Status, email.Attempts, email.SentAt));
    }

    [Theory]
    [InlineData(EmailKind.SignupLink)]
    [InlineData(EmailKind.AlreadyRegistered)]
    [InlineData(EmailKind.ResetPassword)]
    public async Task TC138_Job_khong_dung_toi_email_co_link_hay_ma(EmailKind kind)
    {
        var id = await AddEmailAsync(kind);

        Assert.True(await RunJobAsync());

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 0, (DateTimeOffset?)null), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Empty(_jobSender.Sent);
    }

    [Fact]
    public async Task TC139a_API_dang_gui_thi_job_khong_gui_nua_va_khong_giu_transaction()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert);
        var openTransactions = -1L;
        _apiSender.BeforeSend = async () =>
        {
            openTransactions = await CountOpenTransactionsAsync("learnops_api");
            Assert.True(await RunJobAsync());
        };

        await RunApiAsync();

        Assert.Equal(0, openTransactions);
        Assert.Equal($"outbox/{id}", Assert.Single(_apiSender.Sent).Key);
        Assert.Empty(_jobSender.Sent);
        Assert.Equal(1, (await FindAsync(id)).Attempts);
    }

    [Fact]
    public async Task Job_khong_giu_transaction_luc_gui()
    {
        await AddEmailAsync(EmailKind.TokenReuseAlert);
        var openTransactions = -1L;
        _jobSender.BeforeSend = async () => openTransactions = await CountOpenTransactionsAsync("learnops_job");

        Assert.True(await RunJobAsync());

        Assert.Equal(0, openTransactions);
    }

    [Fact]
    public async Task Cau_dem_transaction_thay_duoc_transaction_dang_mo()
    {
        await using var source = NpgsqlDataSource.Create(database.For("learnops_api"));
        await using var connection = await source.OpenConnectionAsync(Ct);
        await using var transaction = await connection.BeginTransactionAsync(Ct);
        await using var command = new NpgsqlCommand("SELECT 1", connection, transaction);
        await command.ExecuteScalarAsync(Ct);

        Assert.Equal(1, await CountOpenTransactionsAsync("learnops_api"));
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(0, true)]
    [InlineData(-1, true)]
    public async Task Chi_gui_email_da_toi_gio_hen(int secondsUntilDue, bool sent)
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, e => e.ScheduledFor = Now.AddSeconds(secondsUntilDue));

        Assert.True(await RunJobAsync());

        Assert.Equal(sent ? (EmailStatus.Sent, 1) : (EmailStatus.Queued, 0), await StateAsync(id));
    }

    [Fact]
    public async Task Nha_cung_cap_treo_lau_thi_mot_lan_chay_chi_thu_moi_email_mot_luot()
    {
        var first = await AddEmailAsync(EmailKind.TokenReuseAlert);
        var second = await AddEmailAsync(EmailKind.TokenReuseAlert);
        _jobSender.Fail = true;
        _jobSender.BeforeSend = () =>
        {
            _time.Now += TimeSpan.FromMinutes(2);
            return Task.CompletedTask;
        };

        Assert.True(await RunJobAsync());

        Assert.Equal((EmailStatus.Queued, 1), await StateAsync(first));
        Assert.Equal((EmailStatus.Queued, 1), await StateAsync(second));
    }

    [Fact]
    public async Task TC139a_API_va_job_chay_cung_luc_thi_moi_email_chi_di_mot_lan()
    {
        var keys = new List<string>();
        for (var i = 0; i < 20; i++)
        {
            keys.Add($"outbox/{await AddEmailAsync(EmailKind.TokenReuseAlert)}");
        }

        await Task.WhenAll(RunJobAsync(), RunApiAsync(), RunJobAsync(), RunApiAsync());

        Assert.Equal(keys.Order(), _jobSender.Sent.Concat(_apiSender.Sent).Select(sent => sent.Key).Order());
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(0, false)]
    [InlineData(-1, true)]
    public async Task TC139b_Ben_gui_chet_thi_job_nhan_lai_khi_da_qua_claimed_until(int secondsLeft, bool resent)
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, e => Claim(e, attempts: 1, Now.AddSeconds(secondsLeft)));

        Assert.True(await RunJobAsync());

        Assert.Equal(resent ? [$"outbox/{id}"] : [], _jobSender.Sent.Select(sent => sent.Key));
        Assert.Equal(resent ? (EmailStatus.Sent, 2) : (EmailStatus.Sending, 1), await StateAsync(id));
    }

    [Fact]
    public async Task TC141_Gui_loi_thi_hen_lai_sau_1_va_5_phut_roi_failed_ma_job_khong_do()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert);
        _jobSender.Fail = true;

        Assert.True(await RunJobAsync());
        await AssertQueuedAsync(attempts: 1, Now.AddMinutes(1));

        _time.Now = Now.AddMinutes(1);
        Assert.True(await RunJobAsync());
        await AssertQueuedAsync(attempts: 2, Now.AddMinutes(6));

        _time.Now = Now.AddMinutes(6).AddSeconds(-1);
        await RunJobAsync();
        await AssertQueuedAsync(attempts: 2, Now.AddMinutes(6));

        _time.Now = Now.AddMinutes(6);
        Assert.True(await RunJobAsync());
        Assert.Equal((EmailStatus.Failed, 3), await StateAsync(id));

        _jobSender.Fail = false;
        _time.Now = Now.AddHours(1);
        await RunJobAsync();

        // Email hết lượt không gửi lại; chỉ có email báo cho người vận hành (NFR-10).
        Assert.Equal(OpsRecipient, Assert.Single(_jobSender.Sent).Message.To);

        async Task AssertQueuedAsync(int attempts, DateTimeOffset scheduledFor)
        {
            var email = await FindAsync(id);
            Assert.Equal((EmailStatus.Queued, attempts, scheduledFor), (email.Status, email.Attempts, email.ScheduledFor));
        }
    }

    [Theory]
    [InlineData(1, EmailStatus.Sent)]
    [InlineData(0, EmailStatus.Expired)]
    [InlineData(-1, EmailStatus.Expired)]
    public async Task TC142a_Thong_bao_dung_han_hoac_qua_han_thi_khong_gui(int secondsLeft, EmailStatus expected)
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, expiresAt: Now.AddSeconds(secondsLeft));

        Assert.True(await RunJobAsync());

        Assert.Equal(expected, (await FindAsync(id)).Status);
        Assert.Equal(expected == EmailStatus.Sent ? 1 : 0, _jobSender.Sent.Count);
    }

    [Theory]
    [InlineData(UiLanguage.Vi, "LearnOps đã đăng xuất một thiết bị của bạn")]
    [InlineData(UiLanguage.En, "LearnOps signed out one of your devices")]
    public async Task TC142b_API_va_job_gui_ra_cung_mot_noi_dung(UiLanguage language, string subject)
    {
        await AddEmailAsync(EmailKind.TokenReuseAlert, language: language);
        await RunApiAsync();
        await AddEmailAsync(EmailKind.TokenReuseAlert, language: language);
        await RunJobAsync();

        var byApi = Assert.Single(_apiSender.Sent).Message;
        var byJob = Assert.Single(_jobSender.Sent).Message;
        Assert.Equal(byApi, byJob);
        Assert.Equal(subject, byJob.Subject);
        Assert.Contains("Firefox", JsonSerializer.Serialize(byJob), StringComparison.Ordinal);

        // Khóa dịch bị thiếu thì IStringLocalizer trả về chính tên khóa.
        Assert.DoesNotContain("token_reuse_alert", JsonSerializer.Serialize(byJob), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(2, EmailStatus.Sent)]
    [InlineData(3, EmailStatus.Failed)]
    public async Task TC142c_Het_3_luot_ma_ben_gui_chet_thi_failed(int attempts, EmailStatus expected)
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, e => Claim(e, attempts, Now.AddSeconds(-1)));

        Assert.True(await RunJobAsync());

        Assert.Equal((expected, 3), await StateAsync(id));

        // Gửi được thì tới người nhận; hết lượt thì chỉ người vận hành nhận email báo (NFR-10).
        Assert.Equal(expected == EmailStatus.Sent ? "bi-mat@learnops.test" : OpsRecipient, Assert.Single(_jobSender.Sent).Message.To);
    }

    [Fact]
    public async Task TC143_API_treo_thi_ket_qua_den_tre_khong_de_len_ket_qua_cua_job()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert);
        var jobRanAt = Now.AddMinutes(2).AddSeconds(1);
        _apiSender.BeforeSend = async () =>
        {
            _time.Now = jobRanAt;
            Assert.True(await RunJobAsync());
            _time.Now = jobRanAt.AddMinutes(1);
        };

        await RunApiAsync();

        Assert.Equal(Assert.Single(_apiSender.Sent).Key, Assert.Single(_jobSender.Sent).Key);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sent, 2, jobRanAt), (email.Status, email.Attempts, email.SentAt));
    }

    [Fact]
    public async Task Email_dang_gui_ma_qua_han_thi_giu_nguyen_toi_khi_qua_claimed_until()
    {
        var id = await AddEmailAsync(
            EmailKind.ResetPassword, e => Claim(e, attempts: 1, Now.AddSeconds(30)), expiresAt: Now.AddSeconds(-1));

        await RunJobAsync();
        Assert.Equal((EmailStatus.Sending, 1), await StateAsync(id));

        _time.Now = Now.AddSeconds(31);
        await RunJobAsync();
        Assert.Equal((EmailStatus.Expired, 1), await StateAsync(id));
    }

    [Theory]
    [InlineData(99, EmailStatus.Sent)]
    [InlineData(100, EmailStatus.Deferred)]
    public async Task Job_tinh_chung_han_muc_100_email_moi_ngay(int sentToday, EmailStatus expected)
    {
        await AddSentAsync(sentToday);
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert);

        Assert.True(await RunJobAsync());

        var email = await FindAsync(id);
        Assert.Equal((expected, expected == EmailStatus.Sent ? Now : Tomorrow), (email.Status, email.ScheduledFor));
    }

    [Fact]
    public async Task Email_qua_han_tao_hon_32_ngay_truoc_bi_xoa_ngay_trong_lan_chay()
    {
        await AddEmailAsync(EmailKind.SignupLink, expiresAt: Now.AddDays(-32), createdAt: Now.AddDays(-33));

        Assert.True(await RunJobAsync());

        Assert.Equal(0, await ScalarAsync("SELECT count(*) FROM email_outbox"));
    }

    [Fact]
    public async Task Buoc_email_loi_thi_van_don_du_lieu_va_bao_that_bai()
    {
        await AddEmailAsync(EmailKind.TokenReuseAlert, e => e.Status = EmailStatus.Sent, createdAt: Now.AddDays(-33));

        // Hai nơi dựng cùng một loại email làm bộ gửi ném lỗi trước khi nhận việc.
        Assert.False(await RunJobAsync(builder => builder.Services.AddAccountsNoticeEmails()));

        Assert.Equal(0, await ScalarAsync("SELECT count(*) FROM email_outbox"));
        Assert.Contains(_logs.Lines, line => line.Contains("Xử lý email đến hạn lỗi", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC203_Sai_khoa_gui_email_thi_job_bao_loi_va_van_don_du_lieu()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert);
        var old = await AddEmailAsync(EmailKind.TokenReuseAlert, e => e.Status = EmailStatus.Sent, createdAt: Now.AddDays(-33));
        _jobSender.Error = new EmailSendException("resend 401 missing_api_key", accessDenied: true);

        Assert.False(await RunJobAsync());

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 1, "resend 401 missing_api_key"), (email.Status, email.Attempts, email.LastError));
        Assert.Equal(0, await ScalarAsync($"SELECT count(*) FROM email_outbox WHERE id = '{old}'"));
        Assert.Contains(_logs.Lines, line => line.Contains("cần người sửa cấu hình", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TC203_Khong_giai_ma_duoc_noi_dung_thi_job_bao_loi_mot_lan()
    {
        var id = await AddEmailAsync(EmailKind.TokenReuseAlert, e => e.ContentSealed = [1, 2, 3]);

        Assert.False(await RunJobAsync());
        Assert.Equal((EmailStatus.Failed, EmailDispatcher.ContentUnreadableError), ((await FindAsync(id)).Status, (await FindAsync(id)).LastError));

        Assert.True(await RunJobAsync());
    }

    [Fact]
    public async Task TC203_Nha_cung_cap_loi_tam_thoi_thi_job_khong_bao_loi()
    {
        await AddEmailAsync(EmailKind.TokenReuseAlert);
        _jobSender.Fail = true;

        Assert.True(await RunJobAsync());
    }

    [Fact]
    public void Dang_ky_email_co_link_thi_job_khong_khoi_dong()
    {
        var error = Assert.Throws<InvalidOperationException>(() => BuildJob(
            builder => builder.Services.AddSingleton<IEmailComposer>(new LinkComposer(EmailKind.ResetPassword))));
        Assert.Contains(nameof(EmailKind.ResetPassword), error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("EMAIL_CONTENT_KEY")]
    [InlineData("EMAIL_PROVIDER")]
    [InlineData("EMAIL_FROM")]
    public void Thieu_cau_hinh_email_thi_job_khong_khoi_dong_va_bao_ten_bien(string name)
    {
        var error = Assert.Throws<OptionsValidationException>(() => BuildJob(
            builder => builder.Configuration.AddInMemoryCollection([new(name, "")])));
        Assert.Contains(name, error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Log_khong_chua_dia_chi_hay_noi_dung_email()
    {
        await AddEmailAsync(EmailKind.TokenReuseAlert);
        await RunJobAsync();
        await AddEmailAsync(EmailKind.TokenReuseAlert);
        _jobSender.Fail = true;
        await RunJobAsync();

        Assert.Contains(_logs.Lines, line => line.Contains("Đã gửi email", StringComparison.Ordinal));
        Assert.Contains(_logs.Lines, line => line.Contains("lỗi lần 1", StringComparison.Ordinal));

        // Lỗi lạ của máy chủ mail hay kèm địa chỉ người nhận trong câu báo lỗi.
        _jobSender.Error = new InvalidOperationException("rejected bi-mat@learnops.test");
        await AddEmailAsync(EmailKind.TokenReuseAlert);
        await RunJobAsync();

        Assert.Contains(_logs.Lines, line => line.Contains(nameof(InvalidOperationException), StringComparison.Ordinal));
        LogCollector.AssertDoesNotContain(_logs.Lines, StringComparison.OrdinalIgnoreCase, "bi-mat", "Firefox");
    }

    private IHost BuildJob(Action<HostApplicationBuilder>? configure = null) =>
        JobHost.Build([], builder =>
        {
            builder.Configuration.AddInMemoryCollection(JobSettings.For(database.For("learnops_job")));
            builder.Services.AddSingleton<TimeProvider>(_time);
            builder.Services.AddSingleton<IEmailSender>(_jobSender);
            builder.Logging.AddProvider(_logs);
            configure?.Invoke(builder);
        });

    private async Task<bool> RunJobAsync(Action<HostApplicationBuilder>? configure = null)
    {
        using var host = BuildJob(configure);
        return await host.Services.GetRequiredService<JobRunner>().RunAsync(Ct);
    }

    /// <summary>Bên gửi trong tiến trình API: cùng phần đăng ký thật, thêm nơi dựng của email có link.</summary>
    private async Task RunApiAsync()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddLocalization();
        services.AddSingleton<TimeProvider>(_time);
        services.AddSingleton<IEmailSender>(_apiSender);
        services.AddDbContext<LearnOpsDbContext>(options => options.UseLearnOpsPostgres(database.For("learnops_api")));
        services.AddEmailSending(new ConfigurationBuilder().AddInMemoryCollection(JobSettings.For("")).Build());
        services.AddAccountsNoticeEmails();
        foreach (var kind in Enum.GetValues<EmailKind>().Except(EmailPolicy.DeferrableKinds))
        {
            services.AddSingleton<IEmailComposer>(new LinkComposer(kind));
        }

        await using var provider = services.BuildServiceProvider();
        await provider.GetRequiredService<EmailDispatcher>().DispatchDueAsync(Ct);
    }

    private static void Claim(OutboxEmail email, int attempts, DateTimeOffset until)
    {
        email.Status = EmailStatus.Sending;
        email.Attempts = attempts;
        email.ClaimedUntil = until;
    }

    private async Task<Guid> AddEmailAsync(
        EmailKind kind,
        Action<OutboxEmail>? change = null,
        UiLanguage language = UiLanguage.Vi,
        DateTimeOffset? expiresAt = null,
        DateTimeOffset? createdAt = null)
    {
        var email = NewEmail(kind, language, expiresAt, createdAt);
        change?.Invoke(email);
        await using var db = database.CreateContext();
        db.EmailOutbox.Add(email);
        await db.SaveChangesAsync(Ct);
        return email.Id;
    }

    private async Task AddSentAsync(int count)
    {
        await using var db = database.CreateContext();
        for (var i = 0; i < count; i++)
        {
            var email = NewEmail(EmailKind.TokenReuseAlert);
            email.Status = EmailStatus.Sent;
            email.SentAt = Now.AddHours(-1);
            db.EmailOutbox.Add(email);
        }

        await db.SaveChangesAsync(Ct);
    }

    private OutboxEmail NewEmail(
        EmailKind kind, UiLanguage language = UiLanguage.Vi, DateTimeOffset? expiresAt = null, DateTimeOffset? createdAt = null) => new()
        {
            Kind = kind,
            ToEmail = "bi-mat@learnops.test",
            Payload = JsonSerializer.Serialize(new TokenReuseAlertPayload("Firefox", Now), JsonSerializerOptions.Web),
            Language = language,
            Priority = EmailPolicy.Priority(kind),
            Status = EmailStatus.Queued,
            ScheduledFor = _time.Now,
            ExpiresAt = expiresAt ?? _time.Now + EmailPolicy.Lifetime(kind),
            CreatedAt = createdAt ?? _time.Now,
        };

    private async Task<OutboxEmail> FindAsync(Guid id)
    {
        await using var db = database.CreateContext();
        return await db.EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == id, Ct);
    }

    private async Task<(EmailStatus Status, int Attempts)> StateAsync(Guid id)
    {
        var email = await FindAsync(id);
        return (email.Status, email.Attempts);
    }

    private async Task ExecuteAsync(string sql)
    {
        await using var source = NpgsqlDataSource.Create(database.For("learnops_job"));
        await using var command = source.CreateCommand(sql);
        await command.ExecuteNonQueryAsync(Ct);
    }

    /// <summary>Phải hỏi bằng đúng role đang xét: role thường không thấy xact_start của role khác.</summary>
    private Task<long> CountOpenTransactionsAsync(string role) => ScalarAsync(
        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND xact_start IS NOT NULL", role);

    private async Task<long> ScalarAsync(string sql, string role = "learnops_job")
    {
        await using var source = NpgsqlDataSource.Create(database.For(role));
        await using var command = source.CreateCommand(sql);
        return (long)(await command.ExecuteScalarAsync(Ct))!;
    }

    private sealed class MutableTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; }

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class LinkComposer(EmailKind kind) : IEmailComposer
    {
        public EmailKind Kind => kind;

        public Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken) =>
            Task.FromResult(new EmailContent("Có link", ["https://learnops.test/link"]));
    }

    private sealed class RecordingSender : IEmailSender
    {
        private readonly Lock _lock = new();

        public List<(string Key, EmailMessage Message)> Sent { get; } = [];

        public bool Fail { get; set; }

        public Exception? Error { get; set; }

        public Func<Task>? BeforeSend { get; set; }

        public async Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
        {
            if (BeforeSend is not null)
            {
                await BeforeSend();
            }

            if (Error is not null)
            {
                throw Error;
            }

            if (Fail)
            {
                throw new EmailSendException("resend 500");
            }

            lock (_lock)
            {
                Sent.Add((idempotencyKey, message));
            }
        }
    }
}
