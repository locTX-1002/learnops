using System.Net;
using System.Security.Cryptography;
using System.Text;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Passwords;
using Microsoft.Extensions.Logging;

namespace LearnOps.Api.Tests;

// BR-03, TC-04, TC-04b: kiểm mật khẩu lộ bằng k-anonymity và fail open khi HIBP lỗi.
public sealed class HibpPasswordCheckerTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Gui_dung_5_ky_tu_dau_SHA1_viet_hoa_va_header_AddPadding_khop_khong_phan_biet_hoa_thuong()
    {
        const string password = "Password123";
#pragma warning disable CA5350
        var fullHex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
        var prefix = fullHex[..5];
        var suffixLower = fullHex[5..].ToLowerInvariant();

        HttpRequestMessage? captured = null;
        var handler = new StubHandler(req =>
        {
            captured = req;
            var body = $"00000000000000000000000000000000000:5\r\n{suffixLower}:42\r\n";
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "text/plain"),
            });
        });

        var logs = new LogCollector();
        using var loggerFactory = LoggerFactory.Create(b => b.AddProvider(logs));
        using var client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        var checker = new HibpPasswordChecker(client, TimeProvider.System, loggerFactory.CreateLogger<HibpPasswordChecker>());

        var result = await checker.CheckAsync(password, Ct);

        Assert.Equal(PwnedPasswordResult.Pwned, result);
        Assert.NotNull(captured);
        Assert.Equal(HttpMethod.Get, captured.Method);
        Assert.Equal($"https://api.pwnedpasswords.com/range/{prefix}", captured.RequestUri!.ToString());
        Assert.True(captured.Headers.TryGetValues("Add-Padding", out var paddingValues));
        Assert.Equal(["true"], paddingValues);
        Assert.Empty(logs.Lines);
    }

    [Fact]
    public async Task Dong_dem_0_padding_khong_tinh_la_lo()
    {
        const string password = "Safe-Unique-Password-2026!";
#pragma warning disable CA5350
        var fullHex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
        var suffix = fullHex[5..];

        var handler = new StubHandler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent($"{suffix}:0\n", Encoding.UTF8, "text/plain"),
        }));

        var logs = new LogCollector();
        using var loggerFactory = LoggerFactory.Create(b => b.AddProvider(logs));
        using var client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        var checker = new HibpPasswordChecker(client, TimeProvider.System, loggerFactory.CreateLogger<HibpPasswordChecker>());

        var result = await checker.CheckAsync(password, Ct);

        Assert.Equal(PwnedPasswordResult.NotPwned, result);
    }

    [Fact]
    public async Task Dong_hong_khong_co_dau_hai_cham_hoac_sai_dinh_dang_bi_bo_qua_khong_nem_loi()
    {
        // Bỏ kiểm tra dòng không có dấu ":" trong HibpPasswordChecker.IsMatchingPwnedLine thì đỏ.
        const string password = "Password-With-Malformed-Lines!1";
#pragma warning disable CA5350
        var fullHex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
        var suffix = fullHex[5..];

        var logs = new LogCollector();
        using var loggerFactory = LoggerFactory.Create(b => b.AddProvider(logs));

        var mixedHandler = new StubHandler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent($"DONG_HONG_KHONG_CO_HAI_CHAM\r\n\r\n:42\r\n{suffix}:abc\r\n{suffix}:7\r\n", Encoding.UTF8, "text/plain"),
        }));
        using var mixedClient = new HttpClient(mixedHandler) { Timeout = Timeout.InfiniteTimeSpan };
        var mixedChecker = new HibpPasswordChecker(mixedClient, TimeProvider.System, loggerFactory.CreateLogger<HibpPasswordChecker>());
        Assert.Equal(PwnedPasswordResult.Pwned, await mixedChecker.CheckAsync(password, Ct));
        Assert.Empty(logs.Lines);

        var onlyBadHandler = new StubHandler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("KHONG_CO_HAI_CHAM\n:99\n\n", Encoding.UTF8, "text/plain"),
        }));
        using var onlyBadClient = new HttpClient(onlyBadHandler) { Timeout = Timeout.InfiniteTimeSpan };
        var onlyBadChecker = new HibpPasswordChecker(onlyBadClient, TimeProvider.System, loggerFactory.CreateLogger<HibpPasswordChecker>());
        Assert.Equal(PwnedPasswordResult.NotPwned, await onlyBadChecker.CheckAsync(password, Ct));
        Assert.Empty(logs.Lines);
    }

    [Theory]
    [InlineData("http500")]
    [InlineData("network")]
    [InlineData("io")]
    public async Task Loi_dich_vu_tra_Unavailable_ghi_canh_bao_va_khong_lo_mat_khau(string mode)
    {
        const string password = "SecretPassword!99";
#pragma warning disable CA5350
        var fullHex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
        var handler = new StubHandler(_ => mode switch
        {
            "http500" => Task.FromResult(new HttpResponseMessage(HttpStatusCode.InternalServerError)),
            "network" => Task.FromException<HttpResponseMessage>(new HttpRequestException("dns failed")),
            _ => Task.FromException<HttpResponseMessage>(new IOException("stream broken")),
        });

        var logs = new LogCollector();
        using var loggerFactory = LoggerFactory.Create(b => b.AddProvider(logs));
        using var client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        var checker = new HibpPasswordChecker(client, TimeProvider.System, loggerFactory.CreateLogger<HibpPasswordChecker>());

        var result = await checker.CheckAsync(password, Ct);

        Assert.Equal(PwnedPasswordResult.Unavailable, result);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.Ordinal));
        Assert.All(logs.Lines, line =>
        {
            Assert.DoesNotContain(password, line, StringComparison.Ordinal);
            Assert.DoesNotContain(fullHex, line, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(fullHex[..5], line, StringComparison.OrdinalIgnoreCase);
        });
    }

    [Fact]
    public async Task Bien_timeout_3_giay_2900ms_cho_ket_qua_3000ms_va_3100ms_cho_qua_co_log()
    {
        var clock = new ManualTimerTimeProvider(DateTimeOffset.UtcNow);
        var logs = new LogCollector();
        using var loggerFactory = LoggerFactory.Create(b => b.AddProvider(logs));
        using var client = new HttpClient(new HangingHandler()) { Timeout = Timeout.InfiniteTimeSpan };
        var checker = new HibpPasswordChecker(client, clock, loggerFactory.CreateLogger<HibpPasswordChecker>());

        // 2,9 s: chưa quá hạn, vẫn chờ kết quả.
        var checkTask = checker.CheckAsync("AnyValidPassword!1", Ct);
        clock.Advance(TimeSpan.FromMilliseconds(2900));
        await Task.Yield();
        Assert.False(checkTask.IsCompleted);
        Assert.Empty(logs.Lines);

        // Đúng 3,0 s: hết hạn, trả Unavailable và ghi log cảnh báo.
        clock.Advance(TimeSpan.FromMilliseconds(100));
        var at3s = await checkTask;
        Assert.Equal(PwnedPasswordResult.Unavailable, at3s);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.Ordinal));

        // 3,1 s (kiểm riêng yêu cầu mới chạy chậm hơn 3,0 s): vẫn cho qua và có log.
        logs = new LogCollector();
        using var loggerFactory2 = LoggerFactory.Create(b => b.AddProvider(logs));
        var checker2 = new HibpPasswordChecker(client, clock, loggerFactory2.CreateLogger<HibpPasswordChecker>());
        var checkTask2 = checker2.CheckAsync("AnyValidPassword!2", Ct);
        clock.Advance(TimeSpan.FromMilliseconds(3100));
        Assert.Equal(PwnedPasswordResult.Unavailable, await checkTask2);
        Assert.Contains(logs.Lines, line => line.Contains("Warning", StringComparison.Ordinal));
    }

    private sealed class StubHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            responder(request);
    }

    private sealed class HangingHandler : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK);
        }
    }

    private sealed class ManualTimerTimeProvider(DateTimeOffset start) : TimeProvider
    {
        private readonly Lock _gate = new();
        private readonly List<ManualTimer> _timers = [];
        private DateTimeOffset _now = start.ToUniversalTime();

        public override DateTimeOffset GetUtcNow()
        {
            lock (_gate)
            {
                return _now;
            }
        }

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            var timer = new ManualTimer(this, callback, state);
            timer.Change(dueTime, period);
            lock (_gate)
            {
                _timers.Add(timer);
            }

            return timer;
        }

        public void Advance(TimeSpan delta)
        {
            List<(TimerCallback Callback, object? State)> due = [];
            lock (_gate)
            {
                _now = _now.Add(delta);
                foreach (var timer in _timers)
                {
                    if (timer.TryFire(_now, out var cb, out var state))
                    {
                        due.Add((cb, state));
                    }
                }
            }

            foreach (var (cb, state) in due)
            {
                cb(state);
            }
        }

        private sealed class ManualTimer(ManualTimerTimeProvider owner, TimerCallback callback, object? state) : ITimer
        {
            private DateTimeOffset? _dueAt;
            private bool _disposed;

            public bool Change(TimeSpan dueTime, TimeSpan period)
            {
                lock (owner._gate)
                {
                    if (_disposed)
                    {
                        return false;
                    }

                    _dueAt = dueTime == Timeout.InfiniteTimeSpan ? null : owner._now.Add(dueTime);
                    return true;
                }
            }

            public bool TryFire(DateTimeOffset now, out TimerCallback cb, out object? st)
            {
                if (!_disposed && _dueAt is { } due && now >= due)
                {
                    _dueAt = null;
                    cb = callback;
                    st = state;
                    return true;
                }

                cb = null!;
                st = null;
                return false;
            }

            public void Dispose()
            {
                lock (owner._gate)
                {
                    _disposed = true;
                    _dueAt = null;
                }
            }

            public ValueTask DisposeAsync()
            {
                Dispose();
                return ValueTask.CompletedTask;
            }
        }
    }
}
