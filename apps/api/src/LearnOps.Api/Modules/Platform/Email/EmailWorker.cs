namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Chạy trong tiến trình API: gửi email còn chờ lúc khởi động, rồi ngủ tới khi có email mới hoặc tới giờ thử lại.</summary>
public sealed class EmailWorker(
    EmailDispatcher dispatcher, EmailSignal signal, TimeProvider time, ILogger<EmailWorker> logger) : BackgroundService
{
    private static readonly TimeSpan MinDelay = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan DelayAfterError = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            TimeSpan? delay;
            try
            {
                var next = await dispatcher.DispatchDueAsync(stoppingToken);
                delay = next - time.GetUtcNow();
                delay = delay < MinDelay ? MinDelay : delay;
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                // Ví dụ DB tạm mất kết nối. Không để lỗi làm dừng cả API.
                logger.LogError(error, "Worker email lỗi, thử lại sau {Delay}", DelayAfterError);
                delay = DelayAfterError;
            }

            await signal.WaitAsync(delay, time, stoppingToken);
        }
    }
}
