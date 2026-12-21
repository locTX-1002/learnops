using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Primitives;

namespace LearnOps.Api.Common.Http;

/// <summary>
/// API có URL công khai nên chỉ nhận request mang khóa nội bộ của BFF (ADR-0004).
/// IP người dùng chỉ lấy từ header của BFF sau khi khóa đúng.
/// </summary>
public sealed class InternalKeyMiddleware(
    RequestDelegate next, IOptions<InternalKeyOptions> options, ILogger<InternalKeyMiddleware> logger)
{
    public const string KeyHeader = "X-LearnOps-Internal-Key";
    public const string ClientIpHeader = "X-LearnOps-Client-IP";
    public const string HealthPath = "/health";

    private readonly byte[][] _acceptedHashes = [.. options.Value.AcceptedKeys.Select(Hash)];

    public Task InvokeAsync(HttpContext context)
    {
        if (context.Request.Path.Equals(HealthPath, StringComparison.OrdinalIgnoreCase))
        {
            return next(context);
        }

        var headers = context.Request.Headers;
        headers.Remove(KeyHeader, out var key);
        headers.Remove(ClientIpHeader, out var clientIp);
        headers.Remove("X-Forwarded-For");

        if (!IsAccepted(key))
        {
            logger.LogWarning("Từ chối request thiếu hoặc sai khóa nội bộ");
            return ApiProblemWriter.WriteAsync(context, ApiError.InternalKeyInvalid).AsTask();
        }

        // Không có IP hợp lệ thì để trống, không dùng IP của BFF: nếu dùng, mọi người sẽ chung một IP.
        context.Connection.RemoteIpAddress = ParseIp(clientIp);
        if (context.Connection.RemoteIpAddress is null)
        {
            logger.LogWarning("BFF không gửi IP người dùng hợp lệ");
        }

        return next(context);
    }

    private static IPAddress? ParseIp(StringValues value)
    {
        if (value.Count != 1 || !IPAddress.TryParse(value[0], out var ip))
        {
            return null;
        }

        if (ip.IsIPv4MappedToIPv6)
        {
            return ip.MapToIPv4();
        }

        // Bỏ ScopeId của IPv6 (vd: %1) bằng cách dựng lại từ bytes để không gây lỗi khi ghi cột inet.
        return ip.AddressFamily == AddressFamily.InterNetworkV6 && ip.ScopeId != 0
            ? new IPAddress(ip.GetAddressBytes())
            : ip;
    }

    // So trên hash để thời gian không phụ thuộc độ dài hay số ký tự đúng; luôn so đủ các khóa.
    private bool IsAccepted(StringValues value)
    {
        if (value.Count != 1 || string.IsNullOrEmpty(value[0]))
        {
            return false;
        }

        var actual = Hash(value[0]!);
        var accepted = false;
        foreach (var expected in _acceptedHashes)
        {
            accepted |= CryptographicOperations.FixedTimeEquals(actual, expected);
        }

        return accepted;
    }

    private static byte[] Hash(string key) => SHA256.HashData(Encoding.UTF8.GetBytes(key));
}
