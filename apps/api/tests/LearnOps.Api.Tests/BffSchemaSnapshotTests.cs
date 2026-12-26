using System.Runtime.CompilerServices;
using Npgsql;

namespace LearnOps.Api.Tests;

// Giữ db/bff-schema.sql (test Node/Vitest dùng) khớp đúng bảng bff.sessions do migration tạo ra.
public sealed class BffSchemaSnapshotTests(DatabaseFixture database)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Snapshot_bff_schema_khop_bang_sessions_do_migration_tao()
    {
        var snapshotPath = Path.GetFullPath(
            Path.Combine(ProjectDirectory(), "..", "..", "..", "..", "db", "bff-schema.sql"));
        Assert.True(File.Exists(snapshotPath), $"Không tìm thấy file snapshot: {snapshotPath}");
        var snapshotSql = await File.ReadAllTextAsync(snapshotPath, Ct);

        var tempDbName = $"bff_snap_{Guid.NewGuid():N}";
        var tempOwnerConn = new NpgsqlConnectionStringBuilder(database.OwnerConnectionString)
        {
            Database = tempDbName,
            Pooling = false,
        }.ConnectionString;

        await ExecuteSqlAsync(database.OwnerConnectionString, $"CREATE DATABASE {tempDbName}");
        try
        {
            await ExecuteSqlAsync(tempOwnerConn, snapshotSql);

            var expected = await ReadSchemaAsync(database.OwnerConnectionString);
            var actual = await ReadSchemaAsync(tempOwnerConn);

            Assert.Equal(9, expected.Columns.Count);
            Assert.Equal(expected.Columns, actual.Columns);
            Assert.Contains(expected.Constraints, c => c.Name == "pk_sessions" && c.Type == "p");
            Assert.Equal(expected.Constraints, actual.Constraints);
            Assert.Equal(
                ["ix_sessions_api_session_id", "ix_sessions_cookie_hash", "pk_sessions"],
                expected.Indexes.Select(i => i.Name).Order(StringComparer.Ordinal).ToList());
            Assert.Equal(expected.Indexes, actual.Indexes);
        }
        finally
        {
            DatabaseFixture.ReleasePool(tempOwnerConn);
            await ExecuteSqlAsync(
                database.OwnerConnectionString,
                $"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{tempDbName}' AND pid <> pg_backend_pid()");
            await ExecuteSqlAsync(database.OwnerConnectionString, $"DROP DATABASE IF EXISTS {tempDbName}");
        }
    }

    private static async Task<SchemaSnapshot> ReadSchemaAsync(string connectionString)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(Ct);

        var columns = new List<ColumnInfo>();
        await using (var cmd = new NpgsqlCommand("""
            SELECT a.attname,
                   pg_catalog.format_type(a.atttypid, a.atttypmod),
                   a.attnotnull,
                   COALESCE(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '')
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE n.nspname = 'bff'
              AND c.relname = 'sessions'
              AND a.attnum > 0
              AND NOT a.attisdropped
            ORDER BY a.attname
            """, connection))
        await using (var reader = await cmd.ExecuteReaderAsync(Ct))
        {
            while (await reader.ReadAsync(Ct))
            {
                columns.Add(new ColumnInfo(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetBoolean(2),
                    reader.GetString(3)));
            }
        }

        var constraints = new List<ConstraintInfo>();
        await using (var cmd = new NpgsqlCommand("""
            SELECT con.conname,
                   con.contype::text,
                   pg_catalog.pg_get_constraintdef(con.oid)
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'bff'
              AND c.relname = 'sessions'
            ORDER BY con.conname
            """, connection))
        await using (var reader = await cmd.ExecuteReaderAsync(Ct))
        {
            while (await reader.ReadAsync(Ct))
            {
                constraints.Add(new ConstraintInfo(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2)));
            }
        }

        var indexes = new List<IndexInfo>();
        await using (var cmd = new NpgsqlCommand("""
            SELECT indexname, indexdef
            FROM pg_indexes
            WHERE schemaname = 'bff'
              AND tablename = 'sessions'
            ORDER BY indexname
            """, connection))
        await using (var reader = await cmd.ExecuteReaderAsync(Ct))
        {
            while (await reader.ReadAsync(Ct))
            {
                indexes.Add(new IndexInfo(
                    reader.GetString(0),
                    reader.GetString(1)));
            }
        }

        return new SchemaSnapshot(columns, constraints, indexes);
    }

    private static async Task ExecuteSqlAsync(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(Ct);
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(Ct);
    }

    private static string ProjectDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    private sealed record ColumnInfo(string Name, string Type, bool NotNull, string DefaultExpression);

    private sealed record ConstraintInfo(string Name, string Type, string Definition);

    private sealed record IndexInfo(string Name, string Definition);

    private sealed record SchemaSnapshot(
        List<ColumnInfo> Columns,
        List<ConstraintInfo> Constraints,
        List<IndexInfo> Indexes);
}
