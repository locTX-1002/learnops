namespace LearnOps.Api.Tests;

/// <summary>Sinh địa chỉ IPv4 duy nhất trong dải 10.x.y.z bằng cùng cơ số 250 để tránh trùng khi chạy nhiều test.</summary>
public static class TestIpGenerator
{
    private const int Base = 250;
    private static int _counter;

    public static string NextIpv4() => FormatIpv4(Interlocked.Increment(ref _counter));

    internal static string FormatIpv4(int sequence)
    {
        var index = (uint)sequence;
        var octet4 = (index % Base) + 1;
        var octet3 = ((index / Base) % Base) + 1;
        var octet2 = ((index / (Base * Base)) % Base) + 1;
        return $"10.{octet2}.{octet3}.{octet4}";
    }
}
