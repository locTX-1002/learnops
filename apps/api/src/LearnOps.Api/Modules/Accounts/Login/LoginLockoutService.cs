using System.Net;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Login;

public sealed record LockoutState(int FailedCount, int? RetryAfterSeconds)
{
    public bool IsLocked => RetryAfterSeconds is not null;

    public bool RequiresTurnstile => FailedCount >= LoginLockoutService.TurnstileThreshold;
}

/// <summary>
/// Quản lý bộ đếm sai mật khẩu và khóa 15 phút theo cặp email + IP (gộp IPv6 /64).
/// Dùng chung cho đăng nhập (4b), xác thực lại và đổi mật khẩu (4e) (FR-01, ADR-0004).
/// </summary>
public sealed class LoginLockoutService(LearnOpsDbContext db, TimeProvider time)
{
    public const int TurnstileThreshold = 3;
    public const int MaxFailedAttempts = 5;
    public static readonly TimeSpan LockDuration = TimeSpan.FromMinutes(15);

    public async Task<LockoutState> GetStateAsync(
        string normalizedEmail, IPAddress clientIp, CancellationToken cancellationToken = default)
    {
        var ipText = ClientIp.ToLimitKey(clientIp).ToString();
        var now = time.GetUtcNow();

        var row = await db.LoginLockouts.AsNoTracking()
            .Where(x => x.Email == normalizedEmail && x.Ip == ipText)
            .Select(x => new { x.FailedCount, x.LockedUntil })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null)
        {
            return new LockoutState(0, null);
        }

        if (row.LockedUntil is { } lockedUntil)
        {
            if (lockedUntil > now)
            {
                var retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((lockedUntil - now).TotalSeconds));
                return new LockoutState(row.FailedCount, retryAfterSeconds);
            }

            // Hết 15 phút khóa thì coi như bộ đếm đã về 0.
            return new LockoutState(0, null);
        }

        return new LockoutState(row.FailedCount, null);
    }

    /// <summary>
    /// Ghi nhận 1 lần sai bằng UPSERT nguyên tử để các request song song không làm mất lần đếm.
    /// Đếm từ 1 lại nếu dòng cũ đã hết khóa; đủ 5 lần thì đặt locked_until = now + 15 phút.
    /// </summary>
    public async Task<int> RecordFailureAsync(
        string normalizedEmail, IPAddress clientIp, CancellationToken cancellationToken = default)
    {
        var limitIp = ClientIp.ToLimitKey(clientIp);
        var now = time.GetUtcNow();
        var lockUntil = now + LockDuration;

        var rows = await db.Database
            .SqlQuery<int>($"""
                INSERT INTO login_lockouts (email, ip, failed_count, locked_until, updated_at)
                VALUES ({normalizedEmail}, {limitIp}, 1, NULL, {now})
                ON CONFLICT (email, ip) DO UPDATE SET
                    failed_count = CASE
                        WHEN login_lockouts.locked_until IS NOT NULL AND login_lockouts.locked_until <= {now} THEN 1
                        ELSE login_lockouts.failed_count + 1
                    END,
                    locked_until = CASE
                        WHEN login_lockouts.locked_until IS NOT NULL AND login_lockouts.locked_until <= {now} THEN NULL
                        WHEN login_lockouts.locked_until IS NOT NULL THEN login_lockouts.locked_until
                        WHEN login_lockouts.failed_count + 1 >= {MaxFailedAttempts} THEN {lockUntil}
                        ELSE NULL
                    END,
                    updated_at = {now}
                RETURNING failed_count AS "Value"
                """)
            .ToListAsync(cancellationToken);

        return rows[0];
    }

    public Task ResetAsync(string normalizedEmail, IPAddress clientIp, CancellationToken cancellationToken = default)
    {
        var ipText = ClientIp.ToLimitKey(clientIp).ToString();
        return db.LoginLockouts
            .Where(x => x.Email == normalizedEmail && x.Ip == ipText)
            .ExecuteDeleteAsync(cancellationToken);
    }
}
