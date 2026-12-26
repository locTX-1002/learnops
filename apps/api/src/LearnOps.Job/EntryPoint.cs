using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LearnOps.Job;

// Không dùng lệnh cấp cao nhất: lớp Program tự sinh sẽ trùng tên với Program của API.
internal static class EntryPoint
{
    private static async Task<int> Main(string[] args)
    {
        // Windows mặc định không in được tiếng Việt ra console; Linux đã là UTF-8.
        Console.OutputEncoding = Encoding.UTF8;

        using var host = JobHost.Build(args);
        using var stop = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            stop.Cancel();
        };

        // GitHub Actions và Docker dừng bằng SIGTERM: hủy êm để email chưa gửi được trả về hàng đợi.
        using var terminate = PosixSignalRegistration.Create(PosixSignal.SIGTERM, context =>
        {
            context.Cancel = true;
            stop.Cancel();
        });

        try
        {
            return await host.Services.GetRequiredService<JobRunner>().RunAsync(stop.Token) ? 0 : 1;
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            host.Services.GetRequiredService<ILogger<JobRunner>>().LogWarning("Job bị dừng giữa chừng");
            return 1;
        }
    }
}
