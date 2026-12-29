using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts;

/// <summary>Xóa link một lần đã dùng hoặc hết hạn quá 1 ngày (BR-36, TC-93).</summary>
public sealed class OneTimeTokenCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(1);

    public string Name => "link một lần";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.Database.ExecuteSqlAsync(
            $"""
            DELETE FROM one_time_tokens
            WHERE id IN (
                SELECT id
                FROM one_time_tokens
                WHERE used_at < {before} OR expires_at < {before}
                FOR UPDATE SKIP LOCKED)
            """,
            cancellationToken);
    }
}

/// <summary>Xóa yêu cầu đăng ký đã dùng hoặc hết hạn quá 1 ngày (BR-36).</summary>
public sealed class SignupRequestCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(1);

    public string Name => "yêu cầu đăng ký";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.Database.ExecuteSqlAsync(
            $"""
            DELETE FROM signup_requests
            WHERE id IN (
                SELECT id
                FROM signup_requests
                WHERE used_at < {before} OR expires_at < {before}
                FOR UPDATE SKIP LOCKED)
            """,
            cancellationToken);
    }
}

/// <summary>Xóa phiên đã thu hồi hoặc hết hạn quá 30 ngày; refresh token đi theo khóa ngoại (BR-36, TC-93).</summary>
public sealed class SessionCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(30);

    public string Name => "phiên đã kết thúc";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        var idleBefore = before - JwtOptions.SessionIdleTimeout;
        return db.Database.ExecuteSqlAsync(
            $"""
            DELETE FROM sessions
            WHERE id IN (
                SELECT id
                FROM sessions
                WHERE revoked_at < {before} OR absolute_expires_at < {before} OR last_seen_at < {idleBefore}
                FOR UPDATE SKIP LOCKED)
            """,
            cancellationToken);
    }
}

/// <summary>Xóa bộ đếm sai mật khẩu im quá 1 ngày và không còn khóa, kể cả dòng chưa từng khóa (BR-36, TC-137).</summary>
public sealed class LoginLockoutCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(1);

    public string Name => "khóa đăng nhập";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default)
    {
        var before = time.Now - Retention;
        return db.Database.ExecuteSqlAsync(
            $"""
            DELETE FROM login_lockouts
            WHERE (email, ip) IN (
                SELECT email, ip
                FROM login_lockouts
                WHERE updated_at < {before} AND (locked_until IS NULL OR locked_until <= {time.Now})
                FOR UPDATE SKIP LOCKED)
            """,
            cancellationToken);
    }
}

/// <summary>Xóa cứng tài khoản đã quá hạn chờ xóa 7 ngày; dữ liệu người dùng và nhật ký đi theo CASCADE (FR-09).</summary>
public sealed class PendingDeletionCleanup(LearnOpsDbContext db) : ICleanupStep
{
    public string Name => "tài khoản chờ xóa";

    public Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default) =>
        db.Database.ExecuteSqlAsync(
            $"""
            DELETE FROM users
            WHERE id IN (
                SELECT id
                FROM users
                WHERE status = 'pending_deletion' AND deletion_due_at <= {time.Now}
                FOR UPDATE SKIP LOCKED)
            """,
            cancellationToken);
}

public static class AccountsCleanupSetup
{
    public static void AddAccountsCleanup(this IServiceCollection services)
    {
        services.AddScoped<ICleanupStep, OneTimeTokenCleanup>();
        services.AddScoped<ICleanupStep, SignupRequestCleanup>();
        services.AddScoped<ICleanupStep, SessionCleanup>();
        services.AddScoped<ICleanupStep, LoginLockoutCleanup>();
        services.AddScoped<ICleanupStep, PendingDeletionCleanup>();
    }
}
