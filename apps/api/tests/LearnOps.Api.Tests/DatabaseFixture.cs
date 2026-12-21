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

        await RunRolesSqlAsync();
        await ExecuteAsOwnerAsync(string.Join('\n', new[] { "learnops_api", "learnops_bff", "learnops_job" }
            .Select(role => $"ALTER ROLE {role} PASSWORD '{RolePassword}';")));

        await using var owner = CreateContext(OwnerConnectionString);
        await owner.Database.MigrateAsync();

        // Chạy lại sau migration: file phải an toàn khi chạy nhiều lần.
        await RunRolesSqlAsync();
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
        var now = DateTimeOffset.UtcNow;
        var user = new User
        {
            Email = $"{Guid.NewGuid():N}@learnops.test",
            EmailVerifiedAt = now,
            SecurityStamp = "stamp",
            CreatedAt = now,
            UpdatedAt = now,
        };
        await using var db = CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(cancellationToken);
        return user;
    }

    private async Task RunRolesSqlAsync() =>
        await ExecuteAsOwnerAsync(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "roles.sql")));

    private async Task ExecuteAsOwnerAsync(string sql)
    {
        await using var connection = new NpgsqlConnection(OwnerConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }
}
