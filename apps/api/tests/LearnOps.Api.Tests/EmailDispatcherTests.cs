using System.Data.Common;
using System.Security.Cryptography;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LearnOps.Api.Tests;

// BR-29, ADR-0006, TC-80, TC-105, TC-134, TC-139, TC-141. DB thật, giờ giả, nơi gửi giả.
public sealed class EmailDispatcherTests(DatabaseFixture database) : IAsyncLifetime
{
    private static readonly DateTimeOffset Start = new(2026, 12, 20, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset Tomorrow = new(2026, 12, 21, 0, 0, 0, TimeSpan.Zero);

    private readonly FakeSender _sender = new();
    private readonly MutableTime _time = new() { Now = Start };
    private readonly LogCollector _logs = new();
    private readonly EmailContentSealer _sealer = new(RandomNumberGenerator.GetBytes(EmailOptions.ContentKeyLength));
    private readonly SealedWriteInterceptor _sealedWrite = new();
    private readonly Dictionary<EmailKind, FakeComposer> _composers = [];
    private ServiceProvider _services = null!;
    private Func<CancellationToken, Task>? _beforeCompose;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private EmailDispatcher Dispatcher => _services.GetRequiredService<EmailDispatcher>();

    private string _connectionString = null!;

    public async ValueTask InitializeAsync()
    {
        var connectionString = _connectionString = await database.CreateSeparateDatabaseAsync();
        var services = new ServiceCollection();
        services.AddLogging(logging => logging.AddProvider(_logs));
        services.AddDbContext<LearnOpsDbContext>(options => options.UseLearnOpsPostgres(connectionString).AddInterceptors(_sealedWrite));
        services.AddSingleton<TimeProvider>(_time);
        services.AddSingleton<IEmailSender>(_sender);
        services.AddSingleton(_sealer);
        services.AddSingleton<EmailDispatcher>();
        services.AddScoped<IEmailOutbox, EmailOutbox>();
        foreach (var kind in Enum.GetValues<EmailKind>())
        {
            var composer = new FakeComposer(kind, ct => _beforeCompose?.Invoke(ct) ?? Task.CompletedTask);
            _composers[kind] = composer;
            services.AddSingleton<IEmailComposer>(composer);
        }

        _services = services.BuildServiceProvider();
    }

    public async ValueTask DisposeAsync()
    {
        await _services.DisposeAsync();
        DatabaseFixture.ReleasePool(_connectionString);
    }

    [Fact]
    public async Task Gui_xong_thi_ghi_sent_va_khong_gui_lai()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);

        var next = await Dispatcher.DispatchDueAsync(Ct);
        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal($"outbox/{id}", Assert.Single(_sender.Sent).Key);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sent, 1, Start), (email.Status, email.Attempts, email.SentAt));
        Assert.Null(email.ContentSealed);
        Assert.Null(next);
    }

    [Fact]
    public async Task Loi_thi_thu_lai_sau_1_va_5_phut_roi_bo()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        _sender.Fail = () => new EmailSendException("resend 500");

        Assert.Equal(Start.AddMinutes(1), await Dispatcher.DispatchDueAsync(Ct));
        Assert.Equal((EmailStatus.Queued, 1), await StateAsync(id));
        var sealedAfterFirst = (await FindAsync(id)).ContentSealed;
        Assert.NotNull(sealedAfterFirst);

        _time.Now = Start.AddSeconds(59);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Equal((EmailStatus.Queued, 1), await StateAsync(id));

        _time.Now = Start.AddMinutes(1);
        Assert.Equal(Start.AddMinutes(6), await Dispatcher.DispatchDueAsync(Ct));
        Assert.Equal((EmailStatus.Queued, 2), await StateAsync(id));
        var sealedAfterSecond = (await FindAsync(id)).ContentSealed;
        Assert.NotNull(sealedAfterSecond);
        Assert.Equal(sealedAfterFirst, sealedAfterSecond);

        _time.Now = Start.AddMinutes(6);
        Assert.Null(await Dispatcher.DispatchDueAsync(Ct));
        var failed = await FindAsync(id);
        Assert.Equal((EmailStatus.Failed, 3), (failed.Status, failed.Attempts));
        Assert.Null(failed.ContentSealed);
        Assert.Equal(1, _composers[EmailKind.TokenReuseAlert].ComposeCount);

        _sender.Fail = null;
        _time.Now = Start.AddHours(1);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Empty(_sender.Sent);
    }

    [Fact]
    public async Task Hai_ben_cung_gui_thi_moi_email_chi_di_mot_lan()
    {
        var ids = new List<Guid>();
        for (var i = 0; i < 20; i++)
        {
            ids.Add(await EnqueueAsync(EmailKind.NewDevice));
        }

        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Dispatcher.DispatchDueAsync(Ct)));

        Assert.Equal(ids.Select(id => $"outbox/{id}").Order(), _sender.Sent.Select(sent => sent.Key).Order());
    }

    [Fact]
    public async Task Ben_gui_chet_giua_chung_thi_nhan_lai_sau_2_phut_voi_cung_khoa()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        await SetClaimedAsync(id, attempts: 1, until: Start.AddMinutes(2));

        Assert.Equal(Start.AddMinutes(2), await Dispatcher.DispatchDueAsync(Ct));
        Assert.Empty(_sender.Sent);

        _time.Now = Start.AddMinutes(2).AddSeconds(1);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Equal($"outbox/{id}", Assert.Single(_sender.Sent).Key);
    }

    [Fact]
    public async Task Ben_gui_chet_o_lan_thu_3_thi_bo()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var sealedBytes = _sealer.Seal(id, new EmailContent("Tiêu đề mật", ["Nội dung mật"]));
        await SetClaimedAsync(id, attempts: 3, until: Start.AddMinutes(-1), sealedBytes);

        await Dispatcher.DispatchDueAsync(Ct);

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Failed, 3), (email.Status, email.Attempts));
        Assert.Null(email.ContentSealed);
        Assert.Empty(_sender.Sent);
    }

    [Fact]
    public async Task Ket_qua_den_tre_khong_de_len_ben_da_nhan_lai()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var newClaim = Start.AddMinutes(10);
        _sender.BeforeSend = () => SetClaimedAsync(id, attempts: 2, until: newClaim);

        await Dispatcher.DispatchDueAsync(Ct);

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sending, newClaim), (email.Status, email.ClaimedUntil));
    }

    [Fact]
    public async Task TC80b_TC105_Het_100_email_thi_doi_thong_bao_sang_ngay_sau_con_email_co_link_cho_toi_khi_qua_han()
    {
        // Đổi logic dời email thông báo hoặc bỏ email đặt lại quá 30 phút khi hết 100 email/ngày thì đỏ.
        await AddSentTodayAsync(EmailKind.NewDevice, 100);
        var newDevice = await EnqueueAsync(EmailKind.NewDevice);
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var reset = await EnqueueAsync(EmailKind.ResetPassword);

        var next = await Dispatcher.DispatchDueAsync(Ct);

        Assert.Empty(_sender.Sent);
        Assert.Equal(Tomorrow, (await FindAsync(newDevice)).ScheduledFor);
        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(newDevice));
        Assert.Equal(Tomorrow, (await FindAsync(alert)).ScheduledFor);
        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(alert));
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(reset));
        Assert.Equal(Start.AddMinutes(30), next);
        Assert.Contains(_logs.Lines, line => line.Contains("Hết hạn mức", StringComparison.Ordinal)
            && line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal));

        _time.Now = Start.AddMinutes(31);
        Assert.Equal(Tomorrow, await Dispatcher.DispatchDueAsync(Ct));
        Assert.Equal((EmailStatus.Expired, 0), await StateAsync(reset));
        Assert.Empty(_sender.Sent);

        _time.Now = Tomorrow;
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Equal(
            new[] { $"outbox/{alert}", $"outbox/{newDevice}" }.Order(),
            _sender.Sent.Select(x => x.Key).Order());
        Assert.Equal((EmailStatus.Expired, 0), await StateAsync(reset));
    }

    [Fact]
    public async Task Het_70_email_dang_ky_thi_van_gui_duoc_dat_lai_mat_khau()
    {
        await AddSentTodayAsync(EmailKind.SignupLink, 69);
        await AddSentTodayAsync(EmailKind.AlreadyRegistered, 1);
        var signup = await EnqueueAsync(EmailKind.SignupLink);
        var reset = await EnqueueAsync(EmailKind.ResetPassword);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal($"outbox/{reset}", Assert.Single(_sender.Sent).Key);
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(signup));
    }

    [Fact]
    public async Task Email_ben_khac_dang_gui_cung_tinh_vao_han_muc()
    {
        await AddSentTodayAsync(EmailKind.NewDevice, 99);
        var other = await EnqueueAsync(EmailKind.ResetPassword);
        await SetClaimedAsync(other, attempts: 1, until: Start.AddMinutes(1));
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);

        var next = await Dispatcher.DispatchDueAsync(Ct);

        // Chưa gửi vì còn đúng 1 chỗ và bên kia đang giữ; không dời sang ngày sau vì bên kia có thể gửi lỗi.
        Assert.Empty(_sender.Sent);
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(alert));
        Assert.Equal(Start.AddMinutes(1), next);
    }

    [Fact]
    public async Task Email_dang_ky_ben_khac_dang_gui_cung_tinh_vao_70()
    {
        await AddSentTodayAsync(EmailKind.SignupLink, 69);
        var other = await EnqueueAsync(EmailKind.SignupLink);
        await SetClaimedAsync(other, attempts: 1, until: Start.AddMinutes(1));
        var signup = await EnqueueAsync(EmailKind.AlreadyRegistered);
        var reset = await EnqueueAsync(EmailKind.ResetPassword);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal($"outbox/{reset}", Assert.Single(_sender.Sent).Key);
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(signup));
    }

    [Fact]
    public async Task Het_han_muc_ma_co_email_nhan_het_han_thi_khong_kiem_lai_moi_giay()
    {
        await AddSentTodayAsync(EmailKind.NewDevice, 100);
        var dead = await EnqueueAsync(EmailKind.ResetPassword);
        await SetClaimedAsync(dead, attempts: 1, until: Start.AddMinutes(-1));

        var next = await Dispatcher.DispatchDueAsync(Ct);

        // Không trả mốc trong quá khứ (worker sẽ hỏi DB mỗi giây): chờ tới lúc email quá hạn.
        Assert.Equal(Start.AddMinutes(30), next);
    }

    [Fact]
    public async Task API_dung_truoc_khi_gui_thi_tra_email_ve_hang_doi_khong_mat_luot()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        using var stopping = new CancellationTokenSource();
        _beforeCompose = async ct =>
        {
            await stopping.CancelAsync();
            ct.ThrowIfCancellationRequested();
        };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Dispatcher.DispatchDueAsync(stopping.Token));

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 0, (DateTimeOffset?)null), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Empty(_sender.Sent);
    }

    [Fact]
    public async Task API_dung_ngay_sau_khi_nha_cung_cap_nhan_thi_van_ghi_sent()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        using var stopping = new CancellationTokenSource();
        _sender.AfterSend = stopping.Cancel;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Dispatcher.DispatchDueAsync(stopping.Token));

        Assert.Equal((EmailStatus.Sent, 1), await StateAsync(id));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task API_dung_trong_luc_dang_gui_thi_khong_ghi_sent_va_gui_lai_cung_khoa(bool ioError)
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        using var stopping = new CancellationTokenSource();
        var once = true;
        _sender.BeforeSend = async () =>
        {
            if (!once)
            {
                return;
            }

            once = false;
            await stopping.CancelAsync();
            // Nhà cung cấp chưa trả lời thì kết nối bị cắt: hủy token hoặc lỗi mạng.
            throw ioError ? new IOException("connection reset") : new TaskCanceledException();
        };

        await Assert.ThrowsAnyAsync<Exception>(() => Dispatcher.DispatchDueAsync(stopping.Token));

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sending, 1), (email.Status, email.Attempts));
        Assert.Empty(_sender.Sent);

        _time.Now = Start.AddMinutes(2).AddSeconds(1);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Equal($"outbox/{id}", Assert.Single(_sender.Sent).Key);
        var sentEmail = await FindAsync(id);
        Assert.Equal((EmailStatus.Sent, 2), (sentEmail.Status, sentEmail.Attempts));
        Assert.Null(sentEmail.ContentSealed);
        Assert.Equal(1, _composers[EmailKind.TokenReuseAlert].ComposeCount);
    }

    [Fact]
    public async Task Nha_cung_cap_bao_het_han_muc_voi_link_dang_ky_thi_thu_lai_luc_ngay_moi()
    {
        var id = await EnqueueAsync(EmailKind.SignupLink);
        _sender.Fail = () => new EmailSendException("resend 429 daily_quota_exceeded", quotaExceeded: true);

        await Dispatcher.DispatchDueAsync(Ct);

        // Link 24 giờ còn hạn sau 00:00 UTC: thử lại lúc hạn mức mở, không đợi tới lúc link hết hạn.
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 0, new DateTimeOffset(2026, 12, 21, 0, 0, 0, TimeSpan.Zero)), (email.Status, email.Attempts, email.ScheduledFor));
    }

    [Fact]
    public async Task Nha_cung_cap_bao_het_han_muc_voi_email_co_link_thi_cho_toi_khi_qua_han_khong_bao_loi()
    {
        var id = await EnqueueAsync(EmailKind.ResetPassword);
        _sender.Fail = () => new EmailSendException("resend 429 daily_quota_exceeded", quotaExceeded: true);

        await Dispatcher.DispatchDueAsync(Ct);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 0, Start.AddMinutes(30)), (email.Status, email.Attempts, email.ScheduledFor));

        _time.Now = Start.AddMinutes(31);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Equal((EmailStatus.Expired, 0), await StateAsync(id));
        Assert.Empty(_sender.Sent);
    }

    [Fact]
    public async Task Thang_con_duoi_100_email_thi_chi_gui_dat_lai_mat_khau_va_canh_bao_bao_mat()
    {
        await AddSentAsync(EmailKind.NewDevice, 2_901, Start.AddDays(-5));
        var signup = await EnqueueAsync(EmailKind.SignupLink);
        var deletion = await EnqueueAsync(EmailKind.DeletionScheduled);
        var reset = await EnqueueAsync(EmailKind.ResetPassword);
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal(new[] { $"outbox/{alert}", $"outbox/{reset}" }.Order(), _sender.Sent.Select(x => x.Key).Order());
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(signup));
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(deletion));
    }

    [Fact]
    public async Task Het_3000_email_thang_thi_dung_gui_va_doi_thong_bao()
    {
        await AddSentAsync(EmailKind.NewDevice, 3_000, Start.AddDays(-5));
        var reset = await EnqueueAsync(EmailKind.ResetPassword);
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Empty(_sender.Sent);
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(reset));
        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(alert));
    }

    [Fact]
    public async Task Email_dang_gui_da_cham_3000_thi_khong_gui_them_ke_ca_dat_lai_mat_khau()
    {
        await AddSentAsync(EmailKind.NewDevice, 2_999, Start.AddDays(-5));
        var sending = await EnqueueAsync(EmailKind.ResetPassword);
        await SetClaimedAsync(sending, attempts: 1, Start.AddMinutes(5));
        var reset = await EnqueueAsync(EmailKind.ResetPassword);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Empty(_sender.Sent);
        Assert.Equal((EmailStatus.Queued, 0), await StateAsync(reset));
    }

    [Fact]
    public async Task Cham_tran_ngay_log_dung_tran_ngay_va_khong_ghi_tran_thang()
    {
        await AddSentTodayAsync(EmailKind.NewDevice, 100);
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var logsBefore = _logs.Lines.Count;

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(alert));
        Assert.Equal(Tomorrow, (await FindAsync(alert)).ScheduledFor);
        var newLogs = _logs.Lines.Skip(logsBefore).ToList();
        Assert.Contains(newLogs, line =>
            line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal)
            && line.Contains("Hết hạn mức 100 email hôm nay", StringComparison.Ordinal));
        Assert.DoesNotContain(newLogs, line => line.Contains("tháng này", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Cham_tran_thang_log_dung_tran_thang_ke_ca_ngay_cuoi_thang()
    {
        // Đổi log trần tháng về DailyLimit/"hôm nay" trong EmailDispatcher.DeferNoticesAsync thì đỏ.
        // a) Giữa tháng (20/12): dời sang ngày sau theo TC-167 nhưng log đúng trần tháng.
        await AddSentAsync(EmailKind.NewDevice, 3_000, Start.AddDays(-5));
        var midMonthAlert = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var logsBeforeMid = _logs.Lines.Count;

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(midMonthAlert));
        Assert.Equal(Tomorrow, (await FindAsync(midMonthAlert)).ScheduledFor);
        var midLogs = _logs.Lines.Skip(logsBeforeMid).ToList();
        Assert.Contains(midLogs, line =>
            line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal)
            && line.Contains("Hết hạn mức 3000 email tháng này", StringComparison.Ordinal));
        Assert.DoesNotContain(midLogs, line => line.Contains("hôm nay", StringComparison.Ordinal));

        // b) Ngày cuối tháng (31/12, tomorrow == nextMonth): vẫn phải log đúng trần tháng.
        _time.Now = new DateTimeOffset(2026, 12, 31, 10, 0, 0, TimeSpan.Zero);
        var endMonthAlert = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var logsBeforeEnd = _logs.Lines.Count;

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(endMonthAlert));
        Assert.Equal(new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.Zero), (await FindAsync(endMonthAlert)).ScheduledFor);
        var endLogs = _logs.Lines.Skip(logsBeforeEnd).ToList();
        Assert.Contains(endLogs, line =>
            line.Contains("\"level\":\"Warning\"", StringComparison.Ordinal)
            && line.Contains("Hết hạn mức 3000 email tháng này", StringComparison.Ordinal));
        Assert.DoesNotContain(endLogs, line => line.Contains("hôm nay", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Email_thang_truoc_khong_tinh_vao_han_muc_thang_nay()
    {
        await AddSentAsync(EmailKind.NewDevice, 3_000, Start.AddDays(-25));
        var signup = await EnqueueAsync(EmailKind.SignupLink);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal($"outbox/{signup}", Assert.Single(_sender.Sent).Key);
    }

    [Fact]
    public async Task Email_gui_hom_qua_khong_tinh_vao_han_muc_hom_nay()
    {
        await AddSentTodayAsync(EmailKind.NewDevice, 100);
        _time.Now = Tomorrow;
        await EnqueueAsync(EmailKind.TokenReuseAlert);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Single(_sender.Sent);
    }

    [Fact]
    public async Task Nha_cung_cap_bao_het_han_muc_thi_doi_va_khong_mat_luot()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        _sender.Fail = () => new EmailSendException("resend 429 daily_quota_exceeded", quotaExceeded: true);

        Assert.Equal(Tomorrow, await Dispatcher.DispatchDueAsync(Ct));

        Assert.Equal((EmailStatus.Deferred, 0), await StateAsync(id));
    }

    [Fact]
    public async Task Email_uu_tien_cao_di_truoc()
    {
        var notice = await EnqueueAsync(EmailKind.DeletionScheduled);
        var alert = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var reset = await EnqueueAsync(EmailKind.ResetPassword);

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal([$"outbox/{reset}", $"outbox/{alert}", $"outbox/{notice}"], _sender.Sent.Select(sent => sent.Key));
    }

    [Fact]
    public async Task Loi_khong_luong_truoc_khong_lam_lo_dia_chi_email_trong_DB_va_log()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        _sender.Fail = () => new InvalidOperationException("từ chối người nhận bi-mat@learnops.test");

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Equal(nameof(InvalidOperationException), (await FindAsync(id)).LastError);
        Assert.Contains(_logs.Lines, line => line.Contains(id.ToString(), StringComparison.Ordinal));
        Assert.DoesNotContain(_logs.Lines, line => line.Contains("bi-mat@learnops.test", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Loi_thuong_lan_1_thi_lan_2_gui_dung_noi_dung_cu_va_sent_xoa_content_sealed()
    {
        var id = await EnqueueAsync(EmailKind.TokenReuseAlert);
        var attemptMessages = new List<(string Key, EmailMessage Message)>();
        _sender.RecordBeforeFail = (key, msg) => attemptMessages.Add((key, msg));
        _sender.Fail = () => new EmailSendException("resend 500");

        await Dispatcher.DispatchDueAsync(Ct);
        var afterFail = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 1), (afterFail.Status, afterFail.Attempts));
        Assert.NotNull(afterFail.ContentSealed);

        _sender.Fail = null;
        _time.Now = Start.AddMinutes(1);
        await Dispatcher.DispatchDueAsync(Ct);

        var afterSent = await FindAsync(id);
        Assert.Equal((EmailStatus.Sent, 2), (afterSent.Status, afterSent.Attempts));
        Assert.Null(afterSent.ContentSealed);
        Assert.Equal(1, _composers[EmailKind.TokenReuseAlert].ComposeCount);

        var first = Assert.Single(attemptMessages);
        var second = Assert.Single(_sender.Sent);
        Assert.Equal(first.Key, second.Key);
        Assert.Equal(first.Message.Subject, second.Message.Subject);
        Assert.Equal(first.Message.Text, second.Message.Text);
        Assert.Equal(first.Message.Html, second.Message.Html);
    }

    [Fact]
    public async Task Claimed_until_bien_tru_1s_dung_moc_va_cong_1s_dung_noi_dung_cu()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var original = new EmailContent("Tiêu đề gốc", ["Nội dung gốc cố định"]);
        var sealedBytes = _sealer.Seal(id, original);
        var claimedUntil = Start.AddMinutes(2);
        await SetClaimedAsync(id, attempts: 1, until: claimedUntil, sealedBytes);

        // claimed_until - 1s: chưa được nhận lại.
        _time.Now = claimedUntil.AddSeconds(-1);
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Empty(_sender.Sent);
        Assert.Equal((EmailStatus.Sending, 1), await StateAsync(id));

        // Đúng claimed_until: vẫn chưa nhận lại (chỉ nhận khi claimed_until < now).
        _time.Now = claimedUntil;
        await Dispatcher.DispatchDueAsync(Ct);
        Assert.Empty(_sender.Sent);
        Assert.Equal((EmailStatus.Sending, 1), await StateAsync(id));

        // claimed_until + 1s: nhận lại và dùng đúng nội dung cũ.
        _time.Now = claimedUntil.AddSeconds(1);
        await Dispatcher.DispatchDueAsync(Ct);

        var sent = Assert.Single(_sender.Sent);
        Assert.Equal($"outbox/{id}", sent.Key);
        Assert.Equal("Tiêu đề gốc", sent.Message.Subject);
        Assert.Contains("Nội dung gốc cố định", sent.Message.Text, StringComparison.Ordinal);
        Assert.Equal(0, _composers[EmailKind.NewDevice].ComposeCount);
        Assert.Null((await FindAsync(id)).ContentSealed);
    }

    [Fact]
    public async Task Expires_at_bien_tru_1s_van_gui_noi_dung_cu_va_dung_moc_thi_expired_xoa_content_sealed()
    {
        // a) expires_at - 1s: còn gửi được với nội dung cũ.
        var sendableId = await EnqueueAsync(EmailKind.ResetPassword);
        var expiresAt = (await FindAsync(sendableId)).ExpiresAt;
        var sealedSendable = _sealer.Seal(sendableId, new EmailContent("Đặt lại mật khẩu gốc", ["Mã cũ 111222"]));
        await SetQueuedWithSealedAsync(sendableId, sealedSendable, expiresAt.AddSeconds(-1));

        _time.Now = expiresAt.AddSeconds(-1);
        await Dispatcher.DispatchDueAsync(Ct);

        var sent = Assert.Single(_sender.Sent);
        Assert.Equal($"outbox/{sendableId}", sent.Key);
        Assert.Equal("Đặt lại mật khẩu gốc", sent.Message.Subject);
        Assert.Contains("Mã cũ 111222", sent.Message.Text, StringComparison.Ordinal);
        Assert.Equal(0, _composers[EmailKind.ResetPassword].ComposeCount);
        Assert.Null((await FindAsync(sendableId)).ContentSealed);

        // b) Đúng expires_at: chuyển expired và xóa content_sealed, không gửi.
        _sender.Sent.Clear();
        _time.Now = Start;
        var expiredId = await EnqueueAsync(EmailKind.ResetPassword);
        var expiredAt = (await FindAsync(expiredId)).ExpiresAt;
        var sealedExpired = _sealer.Seal(expiredId, new EmailContent("Sắp hết hạn", ["Nội dung"]));
        await SetQueuedWithSealedAsync(expiredId, sealedExpired, expiredAt);

        _time.Now = expiredAt;
        await Dispatcher.DispatchDueAsync(Ct);

        var expiredRow = await FindAsync(expiredId);
        Assert.Equal(EmailStatus.Expired, expiredRow.Status);
        Assert.Null(expiredRow.ContentSealed);
        Assert.Empty(_sender.Sent);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Ban_ma_bi_sua_1_byte_hoac_khoa_khac_thi_failed_content_unreadable_va_khong_gui(bool wrongKey)
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var secretSubject = "BI-MAT-TIEU-DE-482913";
        var sealer = wrongKey
            ? new EmailContentSealer(RandomNumberGenerator.GetBytes(EmailOptions.ContentKeyLength))
            : _sealer;
        var sealedBytes = sealer.Seal(id, new EmailContent(secretSubject, ["BI-MAT-NOI-DUNG"]));
        if (!wrongKey)
        {
            sealedBytes[^1] ^= 0x01;
        }

        await SetQueuedWithSealedAsync(id, sealedBytes, Start);

        await Dispatcher.DispatchDueAsync(Ct);

        var email = await FindAsync(id);
        Assert.Equal(EmailStatus.Failed, email.Status);
        Assert.Equal(EmailDispatcher.ContentUnreadableError, email.LastError);
        Assert.Null(email.ContentSealed);
        Assert.Null(email.ClaimedUntil);
        Assert.Empty(_sender.Sent);
        Assert.Equal(0, _composers[EmailKind.NewDevice].ComposeCount);
        Assert.Contains(_logs.Lines, line => line.Contains(id.ToString(), StringComparison.Ordinal));
        Assert.DoesNotContain(_logs.Lines, line => line.Contains(secretSubject, StringComparison.Ordinal));
        Assert.DoesNotContain(_logs.Lines, line => line.Contains("BI-MAT-NOI-DUNG", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Ban_ma_hong_nhung_mat_viec_truoc_khi_ghi_failed_thi_chi_log_mat_quyen_giu()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var newClaim = Start.AddMinutes(10);
        var sealedBytes = _sealer.Seal(id, new EmailContent("BI-MAT-TIEU-DE", ["BI-MAT-NOI-DUNG"]));
        sealedBytes[^1] ^= 0x01;
        await SetQueuedWithSealedAsync(id, sealedBytes, Start);

        _sealedWrite.BeforeUnreadableFail = async () =>
        {
            _sealedWrite.BeforeUnreadableFail = null;
            await SetClaimedAsync(id, attempts: 2, until: newClaim);
        };

        await Dispatcher.DispatchDueAsync(Ct);

        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sending, 2, newClaim), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Null(email.LastError);
        Assert.Empty(_sender.Sent);
        Assert.Contains(_logs.Lines, line => line.Contains("Mất quyền giữ email", StringComparison.Ordinal) && line.Contains(id.ToString(), StringComparison.Ordinal));
        Assert.DoesNotContain(_logs.Lines, line => line.Contains("đánh dấu lỗi", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Gui_xong_nhung_mat_quyen_giu_truoc_khi_ghi_sent_thi_log_canh_bao_khong_bao_da_gui()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var newClaim = Start.AddMinutes(10);
        _sender.BeforeSend = async () =>
        {
            _sender.BeforeSend = null;
            await SetClaimedAsync(id, attempts: 2, until: newClaim);
        };

        await Dispatcher.DispatchDueAsync(Ct);

        var email = await FindAsync(id);
        Assert.Single(_sender.Sent);
        Assert.Equal((EmailStatus.Sending, 2, newClaim), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Null(email.SentAt);
        Assert.Contains(_logs.Lines, line => line.Contains("Mất quyền giữ email", StringComparison.Ordinal) && line.Contains(id.ToString(), StringComparison.Ordinal));
        Assert.DoesNotContain(_logs.Lines, line => line.Contains("Đã gửi email", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Mat_viec_giua_compose_va_ghi_content_sealed_thi_khong_gui()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        var newClaim = Start.AddMinutes(10);
        _sealedWrite.BeforeExecute = async () =>
        {
            _sealedWrite.BeforeExecute = null;
            await SetClaimedAsync(id, attempts: 2, until: newClaim);
        };

        await Dispatcher.DispatchDueAsync(Ct);

        Assert.Empty(_sender.Sent);
        Assert.Null(_sealedWrite.BeforeExecute);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Sending, 2, newClaim), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Null(email.ContentSealed);
        Assert.Null(email.LastError);
    }

    [Fact]
    public async Task API_dung_giua_compose_va_ghi_content_sealed_thi_tra_email_ve_hang_doi_khong_mat_luot()
    {
        var id = await EnqueueAsync(EmailKind.NewDevice);
        using var stopping = new CancellationTokenSource();
        _sealedWrite.BeforeExecute = async () =>
        {
            _sealedWrite.BeforeExecute = null;
            await stopping.CancelAsync();
            stopping.Token.ThrowIfCancellationRequested();
        };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Dispatcher.DispatchDueAsync(stopping.Token));

        Assert.Null(_sealedWrite.BeforeExecute);
        var email = await FindAsync(id);
        Assert.Equal((EmailStatus.Queued, 0, (DateTimeOffset?)null), (email.Status, email.Attempts, email.ClaimedUntil));
        Assert.Empty(_sender.Sent);
    }

    private async Task<Guid> EnqueueAsync(EmailKind kind)
    {
        await using var scope = _services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
        scope.ServiceProvider.GetRequiredService<IEmailOutbox>().Enqueue(new EmailRequest(kind, "bi-mat@learnops.test", UiLanguage.Vi));
        await db.SaveChangesAsync(Ct);
        return db.ChangeTracker.Entries<OutboxEmail>().Single().Entity.Id;
    }

    private Task AddSentTodayAsync(EmailKind kind, int count) => AddSentAsync(kind, count, Start.AddHours(-1));

    private async Task AddSentAsync(EmailKind kind, int count, DateTimeOffset sentAt)
    {
        await using var scope = _services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>();
        db.EmailOutbox.AddRange(Enumerable.Range(0, count).Select(_ => new OutboxEmail
        {
            Kind = kind,
            ToEmail = "x@learnops.test",
            Language = UiLanguage.Vi,
            Priority = 1,
            Status = EmailStatus.Sent,
            SentAt = sentAt,
            ScheduledFor = Start,
            ExpiresAt = Start,
            CreatedAt = Start,
        }));
        await db.SaveChangesAsync(Ct);
    }

    private async Task SetClaimedAsync(Guid id, int attempts, DateTimeOffset until, byte[]? contentSealed = null)
    {
        await using var scope = _services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>().EmailOutbox.Where(x => x.Id == id).ExecuteUpdateAsync(
            set => set
                .SetProperty(x => x.Status, EmailStatus.Sending)
                .SetProperty(x => x.Attempts, attempts)
                .SetProperty(x => x.ClaimedUntil, until)
                .SetProperty(x => x.ContentSealed, contentSealed),
            Ct);
    }

    private async Task SetQueuedWithSealedAsync(Guid id, byte[] contentSealed, DateTimeOffset scheduledFor)
    {
        await using var scope = _services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>().EmailOutbox.Where(x => x.Id == id).ExecuteUpdateAsync(
            set => set
                .SetProperty(x => x.Status, EmailStatus.Queued)
                .SetProperty(x => x.ScheduledFor, scheduledFor)
                .SetProperty(x => x.ContentSealed, contentSealed),
            Ct);
    }

    private async Task<OutboxEmail> FindAsync(Guid id)
    {
        await using var scope = _services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<LearnOpsDbContext>().EmailOutbox.AsNoTracking().SingleAsync(x => x.Id == id, Ct);
    }

    private async Task<(EmailStatus Status, int Attempts)> StateAsync(Guid id)
    {
        var email = await FindAsync(id);
        return (email.Status, email.Attempts);
    }

    private sealed class MutableTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; }

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeComposer(EmailKind kind, Func<CancellationToken, Task> beforeCompose) : IEmailComposer
    {
        private int _composeCount;

        public EmailKind Kind => kind;

        public int ComposeCount => Volatile.Read(ref _composeCount);

        public async Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
        {
            await beforeCompose(cancellationToken);
            var call = Interlocked.Increment(ref _composeCount);
            return new EmailContent($"{kind} #{call}", [$"nội dung lần {call}"]);
        }
    }

    private sealed class SealedWriteInterceptor : DbCommandInterceptor
    {
        public Func<Task>? BeforeExecute { get; set; }

        public Func<Task>? BeforeUnreadableFail { get; set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (BeforeExecute is not null
                && command.CommandText.Contains("UPDATE", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("email_outbox", StringComparison.OrdinalIgnoreCase)
                && (command.CommandText.Contains("SET content_sealed", StringComparison.OrdinalIgnoreCase)
                    || command.CommandText.Contains("SET \"content_sealed\"", StringComparison.OrdinalIgnoreCase)))
            {
                await BeforeExecute();
            }

            if (BeforeUnreadableFail is not null
                && command.CommandText.Contains("UPDATE", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("email_outbox", StringComparison.OrdinalIgnoreCase)
                && command.CommandText.Contains("last_error", StringComparison.OrdinalIgnoreCase))
            {
                await BeforeUnreadableFail();
            }

            return result;
        }
    }

    private sealed class FakeSender : IEmailSender
    {
        private readonly Lock _lock = new();

        public List<(string Key, EmailMessage Message)> Sent { get; } = [];

        public Func<Exception>? Fail { get; set; }

        public Func<Task>? BeforeSend { get; set; }

        public Action? AfterSend { get; set; }

        public Action<string, EmailMessage>? RecordBeforeFail { get; set; }

        public async Task SendAsync(EmailMessage message, string idempotencyKey, CancellationToken cancellationToken)
        {
            if (BeforeSend is not null)
            {
                await BeforeSend();
            }

            if (Fail is not null)
            {
                RecordBeforeFail?.Invoke(idempotencyKey, message);
                throw Fail();
            }

            lock (_lock)
            {
                Sent.Add((idempotencyKey, message));
            }

            AfterSend?.Invoke();
        }
    }
}
