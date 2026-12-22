using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Logging.Console;

namespace LearnOps.Api.Common.Logging;

/// <summary>Che token trên đường dẫn link đăng ký và đặt lại mật khẩu trước khi ghi log (TC-161, STRIDE I5).</summary>
public static partial class TokenPathMask
{
    public static string Mask(string text) =>
        LinkTokenPathRegex().Replace(text, "$1***");

    [GeneratedRegex(@"(/api/auth/(?:signup|password-reset)/links/)[^/?#\s""'<>\\)]+", RegexOptions.IgnoreCase)]
    private static partial Regex LinkTokenPathRegex();
}

/// <summary>
/// Log JSON một dòng, có traceId để nối BFF và API (NFR-07).
/// Không dùng formatter JSON có sẵn kèm scope vì scope của ASP.NET Core chứa nguyên đường dẫn request,
/// mà đường dẫn có thể mang token của link trong email (STRIDE I5, TC-161).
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
                message = TokenPathMask.Mask(logEntry.Formatter(logEntry.State, logEntry.Exception)),
                exception = logEntry.Exception is { } ex ? TokenPathMask.Mask(ex.ToString()) : null,
            },
            Json));
}

public static class LoggingSetup
{
    public static void AddSafeJsonConsole(this ILoggingBuilder logging) =>
        logging.AddConsoleFormatter<SafeJsonFormatter, ConsoleFormatterOptions>();
}
