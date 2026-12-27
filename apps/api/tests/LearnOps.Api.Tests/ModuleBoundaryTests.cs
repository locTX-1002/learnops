using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;

namespace LearnOps.Api.Tests;

// ADR-0001: module chỉ gọi nhau qua interface đặt ở namespace Contracts của module kia.
public sealed partial class ModuleBoundaryTests
{
    [Fact]
    public void Module_khong_dung_thang_phan_ben_trong_cua_module_khac()
    {
        var modules = Path.Combine(ProjectDirectory(), "..", "..", "src", "LearnOps.Api", "Modules");
        var files = Directory.GetFiles(modules, "*.cs", SearchOption.AllDirectories);
        Assert.NotEmpty(files);

        var violations =
            from file in files
            let owner = Path.GetRelativePath(modules, file).Split(Path.DirectorySeparatorChar)[0]
            from Match match in ModuleReference().Matches(File.ReadAllText(file))
            where match.Groups["module"].Value != owner && match.Groups["rest"].Value != ".Contracts"
            select $"{Path.GetFileName(file)} dùng {match.Value}";

        Assert.Empty(violations);
    }

    // BR-23: thứ tự khóa lộ trình → tuần → mục chỉ giữ được khi mọi câu khóa nằm chung một chỗ để đọc và so.
    [Fact]
    public void Cau_khoa_cua_lo_trinh_chi_nam_trong_file_khoa()
    {
        string[] allowed = ["RoadmapLocks.cs", "RoadmapTrashLocks.cs", "ItemReferenceLookup.cs", "MovedItemCleanup.cs"];
        var roadmaps = Path.Combine(ProjectDirectory(), "..", "..", "src", "LearnOps.Api", "Modules", "Roadmaps");
        var withLocks = Directory.GetFiles(roadmaps, "*.cs", SearchOption.AllDirectories)
            .Where(file => RowLock().IsMatch(File.ReadAllText(file)))
            .Select(file => Path.GetFileName(file)!)
            .ToList();

        Assert.Contains("RoadmapLocks.cs", withLocks);
        Assert.Empty(withLocks.Except(allowed));
    }

    private static string ProjectDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    [GeneratedRegex(@"\bFOR\s+(NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(KEY\s+)?SHARE\b")]
    private static partial Regex RowLock();

    [GeneratedRegex(@"LearnOps\.Api\.Modules\.(?<module>\w+)(?<rest>\.\w+)?")]
    private static partial Regex ModuleReference();
}
