namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Tính phần trăm hoàn thành theo BR-21, làm tròn xuống số nguyên.</summary>
public static class RoadmapProgress
{
    public static int? CalculatePercent(int doneCount, int totalCount)
    {
        if (totalCount <= 0)
        {
            return null;
        }

        // Chia nguyên bằng long để tránh tràn khi nhân 100 và luôn làm tròn xuống (199/200 -> 99).
        return (int)((long)doneCount * 100 / totalCount);
    }
}
