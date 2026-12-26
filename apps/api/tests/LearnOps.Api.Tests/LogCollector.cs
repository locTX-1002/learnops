using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using LearnOps.Api.Common.Logging;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace LearnOps.Api.Tests;

/// <summary>Giữ lại đúng những dòng mà formatter thật sẽ in ra.</summary>
public sealed class LogCollector : ILoggerProvider, ISupportExternalScope
{
    private readonly SafeJsonFormatter _formatter = new(TimeProvider.System);
    private readonly ConcurrentQueue<string> _lines = new();
    private IExternalScopeProvider? _scopes;

    public IReadOnlyCollection<string> Lines => _lines;

    // Mã số ngắn (như OTP 6 số) chỉ tính là lộ khi không nằm liền ký tự hex khác, tránh trùng ngẫu nhiên trong traceId.
    internal static bool ContainsSecret(string line, string secret, StringComparison comparison = StringComparison.Ordinal)
    {
        if (IsShortNumericCode(secret))
        {
            return Regex.IsMatch(
                line,
                $@"(?<![0-9a-fA-F]){Regex.Escape(secret)}(?![0-9a-fA-F])",
                RegexOptions.CultureInvariant,
                TimeSpan.FromSeconds(1));
        }

        return line.Contains(secret, comparison);
    }

    internal static void AssertDoesNotContain(
        IReadOnlyCollection<string> lines,
        StringComparison comparison,
        params string[] secrets)
    {
        foreach (var line in lines)
        {
            foreach (var secret in secrets)
            {
                Assert.False(
                    ContainsSecret(line, secret, comparison),
                    $"Dòng log làm lộ giá trị bí mật '{secret}': {line}");
            }
        }
    }

    private static bool IsShortNumericCode(string value) =>
        value.Length is >= 1 and <= 8 && value.All(char.IsAsciiDigit);

    public ILogger CreateLogger(string categoryName) => new Collector(this, categoryName);

    public void SetScopeProvider(IExternalScopeProvider scopeProvider) => _scopes = scopeProvider;

    public void Dispose()
    {
    }

    private sealed class Collector(LogCollector owner, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => owner._scopes?.Push(state);

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            using var writer = new StringWriter();
            owner._formatter.Write(new LogEntry<TState>(logLevel, category, eventId, state, exception, formatter), owner._scopes, writer);
            owner._lines.Enqueue(writer.ToString());
        }
    }
}
