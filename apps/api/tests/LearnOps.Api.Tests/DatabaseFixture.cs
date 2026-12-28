using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Tests;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(DatabaseFixture))]

namespace LearnOps.Api.Tests;

/// <summary>
/// Một Postgres thật cho cả bộ test (ADR-0002), dựng đúng như khi deploy: db/roles.sql rồi migration bằng user chủ,
/// còn test chạy bằng user runtime. Các test dùng chung DB nên mỗi test tự tạo người dùng riêng.
/// </summary>
public sealed class DatabaseFixture : IAsyncLifetime
{
    private const string RolePassword = "chi-dung-trong-test";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:18.7-alpine3.25")
        .WithDatabase("learnops")
        .WithUsername("learnops_owner")
        .Build();

    public string OwnerConnectionString => _postgres.GetConnectionString();

    public string ApiConnectionString => ConnectionStringFor("learnops_api");

    public string ConnectionStringFor(string role) =>
        new NpgsqlConnectionStringBuilder(OwnerConnectionString) { Username = role, Password = RolePassword }.ConnectionString;

    public async ValueTask InitializeAsync()
    {
        await _postgres.StartAsync();

        await RunRolesSqlAsync(OwnerConnectionString);
        await ExecuteAsync(OwnerConnectionString, string.Join('\n', new[] { "learnops_api", "learnops_bff", "learnops_job", "learnops_backup" }
            .Select(role => $"ALTER ROLE {role} PASSWORD '{RolePassword}';")));

        await MigrateAsync(OwnerConnectionString);

        // Chạy lại sau migration: file phải an toàn khi chạy nhiều lần.
        await RunRolesSqlAsync(OwnerConnectionString);
    }

    /// <summary>DB riêng cho test cần đếm hoặc xử lý mọi dòng, ví dụ hàng đợi email. Trả chuỗi kết nối của user API.</summary>
    public async Task<string> CreateSeparateDatabaseAsync()
    {
        var name = $"rieng_{Guid.NewGuid():N}";
        await ExecuteAsync(OwnerConnectionString, $"CREATE DATABASE {name}");
        // Pooling = false: UseLearnOpsPostgres có MapEnum nên EF Core tạo NpgsqlDataSource riêng,
        // NpgsqlConnection.ClearPool không đóng được pool đó; tắt pool cho DB dùng một lần để tránh lỗi 53300.
        var owner = new NpgsqlConnectionStringBuilder(OwnerConnectionString) { Database = name, Pooling = false }.ConnectionString;
        await RunRolesSqlAsync(owner);
        await MigrateAsync(owner);
        ReleasePool(owner);
        return new NpgsqlConnectionStringBuilder(ApiConnectionString) { Database = name, Pooling = false }.ConnectionString;
    }

    /// <summary>
    /// Đóng kết nối rảnh của pool gắn với một DB riêng. Mỗi DB riêng có pool riêng, kết nối rảnh giữ tới 5 phút,
    /// không đóng thì cộng dồn qua các test và chạm trần max_connections của Postgres (lỗi 53300).
    /// </summary>
    public static void ReleasePool(string connectionString)
    {
        using var connection = new NpgsqlConnection(connectionString);
        NpgsqlConnection.ClearPool(connection);
    }

    public async ValueTask DisposeAsync() => await _postgres.DisposeAsync();

    public LearnOpsDbContext CreateContext() => CreateContext(ApiConnectionString);

    public static LearnOpsDbContext CreateContext(string connectionString)
    {
        var options = new DbContextOptionsBuilder<LearnOpsDbContext>();
        options.UseLearnOpsPostgres(connectionString);
        return new LearnOpsDbContext(options.Options);
    }

    public async Task<User> AddUserAsync(CancellationToken cancellationToken)
    {
        await using var db = CreateContext();
        return await AddUserAsync(db, cancellationToken);
    }

    public static async Task<User> AddUserAsync(LearnOpsDbContext db, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var user = new User
        {
            Email = $"{Guid.NewGuid():N}@learnops.test",
            EmailVerifiedAt = now,
            DisplayName = "Người dùng",
            SecurityStamp = "stamp",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Users.Add(user);
        await db.SaveChangesAsync(cancellationToken);
        return user;
    }

    private static async Task MigrateAsync(string owner)
    {
        await using var db = CreateContext(owner);
        await db.Database.MigrateAsync();
    }

    private static async Task RunRolesSqlAsync(string owner) =>
        await ExecuteAsync(owner, await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "roles.sql")));

    private static async Task ExecuteAsync(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }
}
