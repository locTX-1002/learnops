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

    private static string ProjectDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    [GeneratedRegex(@"LearnOps\.Api\.Modules\.(?<module>\w+)(?<rest>\.\w+)?")]
    private static partial Regex ModuleReference();
}
