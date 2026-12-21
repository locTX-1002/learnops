namespace LearnOps.Api.Tests;

/// <summary>Đồng hồ giả cho test cần tua thời gian (TC-59, TC-112, hết hạn JWT).</summary>
public sealed class FakeTimeProvider(DateTimeOffset start) : TimeProvider
{
    private DateTimeOffset _now = start.ToUniversalTime();

    public override DateTimeOffset GetUtcNow() => _now;

    public void Advance(TimeSpan delta) => _now = _now.Add(delta);

    public void SetUtcNow(DateTimeOffset value) => _now = value.ToUniversalTime();
}
