using System.Threading.Channels;
using LearnOps.Api.Common.Http;

namespace LearnOps.Api.Modules.Platform.Ops;

/// <summary>Nhận tín hiệu từ request, tối đa một lần mỗi giờ. Không dùng đồng hồ hẹn giờ vì sẽ giữ Neon thức cả ngày.</summary>
public sealed class OpsCheckTrigger(TimeProvider time)
{
    private readonly Channel<bool> _channel =
        Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });

    private long _nextCheckTicks;

    public void Request()
    {
        var now = time.GetUtcNow().UtcTicks;
        var next = Interlocked.Read(ref _nextCheckTicks);
        if (now >= next
            && Interlocked.CompareExchange(ref _nextCheckTicks, now + OpsAlertPolicy.ApiCheckInterval.Ticks, next) == next)
        {
            _channel.Writer.TryWrite(true);
        }
    }

    public ValueTask<bool> WaitAsync(CancellationToken cancellationToken) => _channel.Reader.ReadAsync(cancellationToken);
}

/// <summary>Kiểm ở nền để request không phải chờ (NFR-10, TC-135).</summary>
public sealed class OpsCheckWorker(IServiceScopeFactory scopes, OpsCheckTrigger trigger, ILogger<OpsCheckWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            await trigger.WaitAsync(stoppingToken);
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<OpsAlertService>().CheckFromApiAsync(stoppingToken);
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                // Không để lỗi kiểm làm dừng API; giờ sau có request thì kiểm lại.
                logger.LogError(error, "Kiểm tra vận hành lỗi");
            }
        }
    }
}

/// <summary>Đặt sau bước kiểm khóa nội bộ: request lạ từ internet không được đánh thức DB.</summary>
public sealed class OpsCheckMiddleware(RequestDelegate next, OpsCheckTrigger trigger)
{
    public Task InvokeAsync(HttpContext context)
    {
        // Render gọi /health đều đặn; đường đó không chạm DB.
        if (!context.Request.Path.Equals(InternalKeyMiddleware.HealthPath, StringComparison.OrdinalIgnoreCase))
        {
            trigger.Request();
        }

        return next(context);
    }
}
