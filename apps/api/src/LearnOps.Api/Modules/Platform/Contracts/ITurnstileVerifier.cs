using System.Net;

namespace LearnOps.Api.Modules.Platform.Contracts;

public enum TurnstileResult
{
    Passed,
    Failed,
    Unavailable,
}

/// <summary>Kiểm token Cloudflare Turnstile phía máy chủ (BR-46).</summary>
public interface ITurnstileVerifier
{
    Task<TurnstileResult> VerifyAsync(string? token, IPAddress? remoteIp, CancellationToken cancellationToken = default);
}
