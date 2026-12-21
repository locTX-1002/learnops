using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Logging.Console;

namespace LearnOps.Api.Common.Logging;

/// <summary>
/// Log JSON một dòng, có traceId để nối BFF và API (NFR-07).
/// Không dùng formatter JSON có sẵn kèm scope vì scope của ASP.NET Core chứa nguyên đường dẫn request,
/// mà đường dẫn có thể mang token của link trong email (STRIDE I5).
/// </summary>
public sealed class SafeJsonFormatter(TimeProvider time) : ConsoleFormatter(FormatterName)
{
    public const string FormatterName = "learnops-json";

    private static readonly JsonSerializerOptions Json = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public override void Write<TState>(in LogEntry<TState> logEntry, IExternalScopeProvider? scopeProvider, TextWriter textWriter) =>
        textWriter.WriteLine(JsonSerializer.Serialize(
            new
            {
                time = time.GetUtcNow(),
                level = logEntry.LogLevel.ToString(),
                category = logEntry.Category,
                traceId = Activity.Current?.TraceId.ToString(),
                message = logEntry.Formatter(logEntry.State, logEntry.Exception),
                exception = logEntry.Exception?.ToString(),
            },
            Json));
}

public static class LoggingSetup
{
    public static void AddSafeJsonConsole(this ILoggingBuilder logging) =>
        logging.AddConsoleFormatter<SafeJsonFormatter, ConsoleFormatterOptions>();
}
