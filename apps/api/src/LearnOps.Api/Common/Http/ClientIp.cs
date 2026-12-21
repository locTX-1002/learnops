using System.Net;
using System.Net.Sockets;

namespace LearnOps.Api.Common.Http;

/// <summary>Chuẩn hóa IP cho khóa đăng nhập và giới hạn tần suất: IPv4 giữ nguyên, IPv6 gộp /64 (ADR-0004, BR-40).</summary>
public static class ClientIp
{
    public static IPAddress ToLimitKey(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6)
        {
            return ip.MapToIPv4();
        }

        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            return ip;
        }

        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            var bytes = ip.GetAddressBytes();
            bytes.AsSpan(8).Clear();
            return new IPAddress(bytes);
        }

        return ip;
    }
}
