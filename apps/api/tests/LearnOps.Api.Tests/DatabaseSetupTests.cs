using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LearnOps.Api.Tests;

public sealed class DatabaseSetupTests
{
    [Fact(DisplayName = "Kết nối rảnh tự đóng trước khi Neon ngủ (5 phút), nếu không request đầu sau đó lỗi 500")]
    public void Idle_connections_close_before_neon_suspends()
    {
        Assert.Equal(60, IdleLifetimeOf("Host=localhost;Database=learnops"));
    }

    [Fact(DisplayName = "Chuỗi kết nối đặt sẵn thời gian rảnh thì giữ giá trị đó")]
    public void Explicit_idle_lifetime_is_kept()
    {
        Assert.Equal(20, IdleLifetimeOf("Host=localhost;Database=learnops;Connection Idle Lifetime=20"));
    }

    private static int IdleLifetimeOf(string connectionString)
    {
        var options = new DbContextOptionsBuilder<LearnOpsDbContext>();
        options.UseLearnOpsPostgres(connectionString);
        using var db = new LearnOpsDbContext(options.Options);
        return new NpgsqlConnectionStringBuilder(db.Database.GetConnectionString()).ConnectionIdleLifetime;
    }
}
