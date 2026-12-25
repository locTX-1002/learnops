using LearnOps.Api.Modules.Roadmaps;

namespace LearnOps.Api.Tests;

// FR-03, BR-21, TC-12.
public sealed class RoadmapProgressTests
{
    [Theory]
    [InlineData(0, 0)]
    [InlineData(-1, 0)]
    public void Khong_co_muc_tra_null(int doneCount, int totalCount)
    {
        // Đổi nhánh totalCount <= 0 trả 0 thay vì null thì đỏ.
        Assert.Null(RoadmapProgress.CalculatePercent(doneCount, totalCount));
    }

    [Theory]
    [InlineData(0, 1, 0)]
    [InlineData(0, 4, 0)]
    [InlineData(1, 1, 100)]
    [InlineData(4, 4, 100)]
    [InlineData(200, 200, 100)]
    public void Khong_co_muc_xong_tra_0_va_xong_het_tra_100(int doneCount, int totalCount, int expected)
    {
        // Đổi công thức làm 0 mục xong khác 0 hoặc xong hết khác 100 thì đỏ.
        Assert.Equal(expected, RoadmapProgress.CalculatePercent(doneCount, totalCount));
    }

    [Theory]
    [InlineData(1, 3, 33)]
    [InlineData(2, 3, 66)]
    [InlineData(1, 4, 25)]
    [InlineData(1, 2, 50)]
    [InlineData(199, 200, 99)]
    [InlineData(10, 24, 41)]
    public void Lam_tron_xuong_cac_moc_bien(int doneCount, int totalCount, int expected)
    {
        // Đổi phép chia nguyên làm tròn xuống sang Math.Round hoặc cộng 0.5 thì đỏ.
        Assert.Equal(expected, RoadmapProgress.CalculatePercent(doneCount, totalCount));
    }
}
