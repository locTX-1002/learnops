using Npgsql;
using Testcontainers.PostgreSql;

namespace LearnOps.Api.Tests;

// Test tích hợp chạy Postgres thật qua Testcontainers (ADR-0002), cùng image với docker-compose.yml.
public sealed class PostgresTests : IAsyncLifetime
{
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:18.7-alpine3.25").Build();

    public async ValueTask InitializeAsync() => await _postgres.StartAsync();

    public async ValueTask DisposeAsync() => await _postgres.DisposeAsync();

    [Fact]
    public async Task Postgres_18_co_citext_va_unaccent()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var conn = new NpgsqlConnection(_postgres.GetConnectionString());
        await conn.OpenAsync(ct);

        Assert.StartsWith("18.", conn.ServerVersion, StringComparison.Ordinal);

        await using var cmd = new NpgsqlCommand(
            "CREATE EXTENSION citext; CREATE EXTENSION unaccent; SELECT unaccent('ghi chú')::citext = 'GHI CHU'", conn);
        Assert.True((bool)(await cmd.ExecuteScalarAsync(ct))!);
    }
}
