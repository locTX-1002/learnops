using System.Reflection;
using System.Text.RegularExpressions;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;

namespace LearnOps.Api.Tests;

// ADR-0006: migration chạy trước khi bản mới lên, và rollback chỉ đổi code. Bản cũ phải chạy được với DB mới, nên migration chỉ được thêm.
// Muốn bỏ cột: bản này ngừng dùng cột, bản sau mới xóa, rồi ghi migration đó vào Allowed kèm lý do.
public sealed partial class MigrationSafetyTests
{
    // Các migration tới mốc này có trước lần deploy đầu tiên, chưa có bản cũ nào để hỏng.
    private const string LastBeforeFirstDeploy = "20261227102850_GrantBackupJobRuns";

    private static readonly Dictionary<string, string> Allowed = [];

    [Fact]
    public void Migration_moi_chi_them_khong_lam_hong_ban_dang_chay()
    {
        var migrations = typeof(LearnOpsDbContext).Assembly.GetTypes()
            .Select(type => (Type: type, type.GetCustomAttribute<MigrationAttribute>()?.Id))
            .Where(m => m.Id is not null)
            .ToList();
        Assert.Contains(migrations, m => m.Id == LastBeforeFirstDeploy);

        var violations =
            from m in migrations
            where string.CompareOrdinal(m.Id, LastBeforeFirstDeploy) > 0 && !Allowed.ContainsKey(m.Id!)
            from operation in ((Migration)Activator.CreateInstance(m.Type)!).UpOperations
            where IsBreaking(operation)
            select $"{m.Id}: {operation.GetType().Name}";

        Assert.Empty(violations);
    }

    [Fact]
    public void Nhan_ra_thao_tac_lam_hong_ban_cu()
    {
        MigrationOperation[] breaking =
        [
            new DropColumnOperation(),
            new DropTableOperation(),
            new RenameColumnOperation(),
            new RenameTableOperation(),
            new AddColumnOperation { IsNullable = false },
            new AlterColumnOperation { ColumnType = "text", IsNullable = false, OldColumn = { ColumnType = "text", IsNullable = true } },
            new AlterColumnOperation { ColumnType = "integer", OldColumn = { ColumnType = "text" } },
            new SqlOperation { Sql = "ALTER TABLE notes\n  DROP COLUMN title" },
            new SqlOperation { Sql = "alter table notes rename to notes_old" },
        ];
        MigrationOperation[] safe =
        [
            new AddColumnOperation { IsNullable = true },
            new AddColumnOperation { IsNullable = false, DefaultValue = 0 },
            new CreateTableOperation(),
            new CreateIndexOperation(),
            new DropIndexOperation(),
            new AlterColumnOperation { ColumnType = "text", IsNullable = true, OldColumn = { ColumnType = "text" } },
            new SqlOperation { Sql = "GRANT INSERT ON job_runs TO learnops_backup" },
        ];

        Assert.All(breaking, operation => Assert.True(IsBreaking(operation), operation.GetType().Name));
        Assert.All(safe, operation => Assert.False(IsBreaking(operation), operation.GetType().Name));
    }

    private static bool IsBreaking(MigrationOperation operation) => operation switch
    {
        DropColumnOperation or DropTableOperation or DropSchemaOperation => true,
        RenameColumnOperation or RenameTableOperation => true,
        // Bản cũ không biết cột mới nên INSERT của nó sẽ lỗi nếu cột bắt buộc mà không có mặc định.
        AddColumnOperation add => !add.IsNullable && add.DefaultValue is null && add.DefaultValueSql is null && add.ComputedColumnSql is null,
        AlterColumnOperation alter => (alter.OldColumn.IsNullable && !alter.IsNullable) || alter.ColumnType != alter.OldColumn.ColumnType,
        SqlOperation sql => BreakingSql().IsMatch(sql.Sql),
        _ => false,
    };

    [GeneratedRegex(@"\bDROP\s+(COLUMN|TABLE|SCHEMA)\b|\bRENAME\s+(COLUMN|TO)\b|\bSET\s+NOT\s+NULL\b", RegexOptions.IgnoreCase)]
    private static partial Regex BreakingSql();
}
