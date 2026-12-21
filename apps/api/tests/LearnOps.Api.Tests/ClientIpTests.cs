using System.Net;
using LearnOps.Api.Common.Http;

namespace LearnOps.Api.Tests;

// ADR-0004, BR-40: IPv4 giữ nguyên, IPv6 gộp theo dải /64.
public sealed class ClientIpTests
{
    [Theory]
    [InlineData("203.0.113.10", "203.0.113.10")]
    [InlineData("::ffff:203.0.113.10", "203.0.113.10")]
    [InlineData("2001:db8:1:1::10", "2001:db8:1:1::")]
    [InlineData("2001:db8:1:1:abcd:ef01:2345:6789", "2001:db8:1:1::")]
    [InlineData("2001:db8:1:2::10", "2001:db8:1:2::")]
    public void ToLimitKey_chuan_hoa_dung_IPv4_va_IPv6_64(string input, string expected)
    {
        var result = ClientIp.ToLimitKey(IPAddress.Parse(input));

        Assert.Equal(IPAddress.Parse(expected), result);
        Assert.Equal(expected, result.ToString());
    }
}
