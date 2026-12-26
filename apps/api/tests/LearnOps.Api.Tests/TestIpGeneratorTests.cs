using System.Net;
using System.Net.Sockets;

namespace LearnOps.Api.Tests;

public sealed class TestIpGeneratorTests
{
    [Fact]
    public void NextIpv4_sinh_60000_IP_khong_trung_va_hop_le()
    {
        const int count = 60_000;
        var seen = new HashSet<string>(count, StringComparer.Ordinal);

        for (var i = 0; i < count; i++)
        {
            var ip = TestIpGenerator.NextIpv4();
            Assert.True(IPAddress.TryParse(ip, out var parsed), $"IP không hợp lệ: {ip}");
            Assert.Equal(AddressFamily.InterNetwork, parsed.AddressFamily);
            Assert.True(seen.Add(ip), $"Bị trùng IP ở lần sinh {i + 1}: {ip}");
        }

        Assert.Equal(count, seen.Count);
    }

    [Fact]
    public void FormatIpv4_khong_trung_o_moc_250_va_255()
    {
        Assert.NotEqual(TestIpGenerator.FormatIpv4(1), TestIpGenerator.FormatIpv4(251));
        Assert.NotEqual(TestIpGenerator.FormatIpv4(250), TestIpGenerator.FormatIpv4(500));
        Assert.NotEqual(TestIpGenerator.FormatIpv4(255), TestIpGenerator.FormatIpv4(505));
    }
}
