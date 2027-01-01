using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Tests;

// ADR-0001: module chỉ gọi nhau qua interface đặt ở namespace Contracts của module kia.
public sealed partial class ModuleBoundaryTests
{
    private const string ModulePrefix = "LearnOps.Api.Modules.";

    // Truy cập chéo còn giữ lại, mỗi dòng phải có lý do. Sửa xong thì xóa dòng (test bắt ngoại lệ thừa).
    private static readonly Dictionary<string, string> AllowedTableAccess = new()
    {
        // BR-24: đếm thư theo địa chỉ và dải IP; tách ra contract phải chuyển cả câu đếm `<<=` của hạn mức đăng ký.
        ["SignupService.cs -> email_outbox"] = "hạn mức đăng ký đếm trên hàng đợi thư",
    };

    [Fact]
    public void Module_khong_dung_thang_phan_ben_trong_cua_module_khac()
    {
        var violations =
            from file in ModuleFiles()
            from Match match in ModuleReference().Matches(File.ReadAllText(file.Path))
            where match.Groups["module"].Value != file.Owner && match.Groups["rest"].Value != ".Contracts"
            select $"{Path.GetFileName(file.Path)} dùng {match.Value}";

        Assert.Empty(violations);
    }

    // `using` không lộ được truy vấn đi qua DbContext chung, nên soát thêm tên DbSet và tên bảng trong SQL.
    [Fact]
    public void Module_khong_truy_van_thang_bang_cua_module_khac()
    {
        // Chỉ dựng model EF, không mở kết nối nên không cần Docker.
        using var db = new LearnOpsDbContext(
            new DbContextOptionsBuilder<LearnOpsDbContext>().UseNpgsql("Host=unused").UseSnakeCaseNamingConvention().Options);
        var tables = db.Model.GetEntityTypes()
            .Where(entity => entity.ClrType.Namespace!.StartsWith(ModulePrefix, StringComparison.Ordinal))
            .Select(entity => (
                Table: entity.GetTableName()!,
                Owner: entity.ClrType.Namespace![ModulePrefix.Length..].Split('.')[0],
                Sets: typeof(LearnOpsDbContext).GetProperties()
                    .Where(p => p.PropertyType == typeof(DbSet<>).MakeGenericType(entity.ClrType))
                    .Select(p => $@"\.{p.Name}\b")
                    .Append($@"\bSet<{entity.ClrType.Name}>")))
            .Select(t => (
                t.Table,
                t.Owner,
                Access: new Regex($@"(?i:\b(FROM|JOIN|UPDATE|INTO))\s+{t.Table}\b|\bdb\s*({string.Join('|', t.Sets)})")))
            .ToList();
        Assert.NotEmpty(tables);

        var found = (
            from file in ModuleFiles()
            let code = LineComment().Replace(File.ReadAllText(file.Path), "")
            from table in tables
            where table.Owner != file.Owner && table.Access.IsMatch(code)
            select $"{Path.GetFileName(file.Path)} -> {table.Table}").ToList();

        Assert.Empty(found.Except(AllowedTableAccess.Keys));
        Assert.Empty(AllowedTableAccess.Keys.Except(found));
    }

    // BR-23: thứ tự khóa lộ trình → tuần → mục chỉ giữ được khi mọi câu khóa nằm chung một chỗ để đọc và so.
    [Fact]
    public void Cau_khoa_cua_lo_trinh_chi_nam_trong_file_khoa()
    {
        string[] allowed = ["RoadmapLocks.cs", "RoadmapTrashLocks.cs", "ItemReferenceLookup.cs", "MovedItemCleanup.cs"];
        var withLocks = ModuleFiles()
            .Where(file => file.Owner == "Roadmaps"
                && RowLock().IsMatch(LineComment().Replace(File.ReadAllText(file.Path), "")))
            .Select(file => Path.GetFileName(file.Path))
            .ToList();

        Assert.Contains("RoadmapLocks.cs", withLocks);
        Assert.Empty(withLocks.Except(allowed));
    }

    private static List<(string Path, string Owner)> ModuleFiles()
    {
        var modules = Path.Combine(ProjectDirectory(), "..", "..", "src", "LearnOps.Api", "Modules");
        var files = Directory.GetFiles(modules, "*.cs", SearchOption.AllDirectories)
            .Select(file => (file, Path.GetRelativePath(modules, file).Split(Path.DirectorySeparatorChar)[0]))
            .ToList();
        Assert.NotEmpty(files);
        return files;
    }

    private static string ProjectDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    [GeneratedRegex(@"\bFOR\s+(NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(KEY\s+)?SHARE\b", RegexOptions.IgnoreCase)]
    private static partial Regex RowLock();

    [GeneratedRegex(@"//[^\r\n]*")]
    private static partial Regex LineComment();

    [GeneratedRegex(@"LearnOps\.Api\.Modules\.(?<module>\w+)(?<rest>\.\w+)?")]
    private static partial Regex ModuleReference();
}
