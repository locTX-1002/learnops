using System.Text;
using LearnOps.Api.Modules.Platform.Cleanup;
using Microsoft.Extensions.DependencyInjection;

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

        return await host.Services.GetRequiredService<CleanupRunner>().RunAsync(stop.Token) ? 0 : 1;
    }
}
