using System.Net;
using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Accounts;

/// <summary>Yêu cầu đăng ký đang chờ xác minh email; chưa có tài khoản (FR-01, BR-39, BR-45).</summary>
public sealed class SignupRequest
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required string Email { get; init; }

    public required byte[] TokenHash { get; init; }

    /// <summary>HMAC của mã 6 số, không phải hash thường, vì mã 6 số dò được hết.</summary>
    public required byte[] CodeHash { get; init; }

    public short CodeAttempts { get; set; }

    public short CodeFails24h { get; set; }

    public DateTimeOffset? CodeFailsSince { get; set; }

    public DateTimeOffset? CodeLockedUntil { get; set; }

    public required DateTimeOffset CodeExpiresAt { get; init; }

    public required DateTimeOffset ExpiresAt { get; init; }

    public byte[]? CompletionTokenHash { get; set; }

    public DateTimeOffset? CompletionExpiresAt { get; set; }

    public DateTimeOffset? UsedAt { get; set; }

    public required UiLanguage Language { get; init; }

    public IPAddress? RequestIp { get; init; }

    public required DateTimeOffset CreatedAt { get; init; }
}
