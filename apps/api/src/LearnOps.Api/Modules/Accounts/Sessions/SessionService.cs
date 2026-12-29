using System.Buffers.Text;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Tạo phiên, xoay vòng refresh token, phát hiện dùng lại và đăng xuất (FR-12, BR-17, BR-18).</summary>
public sealed class SessionService(
    LearnOpsDbContext db,
    AccessTokenIssuer tokenIssuer,
    IEmailOutbox emailOutbox,
    TimeProvider time)
{
    private const string RefreshTokenPrefix = "rt_";
    private const int RefreshTokenBytes = 32;
    private const int MaxUserAgentLength = 400;

    /// <summary>Tạo phiên mới và cặp token (phiếu 4b gọi sau khi kiểm mật khẩu đúng).</summary>
    public async Task<SessionTokens> CreateAsync(
        Guid userId, string? userAgent, IPAddress? ip, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var absoluteExpiresAt = now + JwtOptions.SessionAbsoluteLifetime;
        var session = new Session
        {
            UserId = userId,
            AuthTime = now,
            LastSeenAt = now,
            AbsoluteExpiresAt = absoluteExpiresAt,
            UserAgent = NormalizeUserAgent(userAgent),
            Ip = ip,
            CreatedAt = now,
        };

        var (rawRefresh, refreshExpiresAt) = CreateRefreshTokenEntity(session.Id, now, absoluteExpiresAt);
        db.Sessions.Add(session);
        await db.SaveChangesAsync(cancellationToken);

        var (accessToken, accessExpiresAt) = tokenIssuer.Create(userId, session.Id, session.AuthTime, now);
        return new SessionTokens(session.Id, accessToken, accessExpiresAt, rawRefresh, refreshExpiresAt);
    }

    /// <summary>Xoay vòng refresh token dùng một lần; phát hiện dùng lại thì thu hồi cả phiên và xếp email cảnh báo.</summary>
    public async Task<RefreshResult> RefreshAsync(
        string? rawRefreshToken, IPAddress? requestIp, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(rawRefreshToken)
            || !rawRefreshToken.StartsWith(RefreshTokenPrefix, StringComparison.Ordinal))
        {
            return RefreshResult.Fail(SessionTokenFailure.Expired);
        }

        var tokenHash = HashRefreshToken(rawRefreshToken);
        var now = time.GetUtcNow();

        var row = await (
            from token in db.RefreshTokens.AsNoTracking()
            join session in db.Sessions.AsNoTracking() on token.SessionId equals session.Id
            where token.TokenHash == tokenHash
            select new RefreshTokenRow(
                token.Id,
                token.SessionId,
                token.UsedAt,
                token.ExpiresAt,
                session.UserId,
                session.AuthTime,
                session.LastSeenAt,
                session.AbsoluteExpiresAt,
                session.RevokedAt,
                session.UserAgent))
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null || row.SessionRevokedAt is not null || IsSessionExpired(row.SessionLastSeenAt, row.SessionAbsoluteExpiresAt, now))
        {
            return RefreshResult.Fail(SessionTokenFailure.Expired);
        }

        if (row.UsedAt is not null)
        {
            await using var reuseTx = await db.Database.BeginTransactionAsync(cancellationToken);
            var reuseResult = await RevokeForReuseInTransactionAsync(row, requestIp, now, cancellationToken);
            await reuseTx.CommitAsync(cancellationToken);
            return reuseResult;
        }

        if (row.ExpiresAt <= now)
        {
            return RefreshResult.Fail(SessionTokenFailure.Expired);
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa dòng sessions không điều kiện (FOR NO KEY UPDATE) ngay đầu transaction để giữ chặt
        // thứ tự khóa sessions -> refresh_tokens ở mọi nhánh (refresh, logout, reuse), bất kể mốc 5 phút.
        // Nếu chỉ dựa vào UPDATE last_seen_at thì khi < 5 phút (khớp 0 dòng) sessions không bị khóa:
        // INSERT refresh_tokens mới chỉ lấy FOR KEY SHARE (tương thích với FOR NO KEY UPDATE của
        // LogoutAsync/RevokeForReuse) nên không deadlock nhưng có thể để sót refresh token mới có used_at IS NULL.
        var lockedRows = await db.Database
            .SqlQuery<DateTimeOffset?>(
                $"SELECT revoked_at AS \"Value\" FROM sessions WHERE id = {row.SessionId} FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRows.Count == 0 || lockedRows[0] is not null)
        {
            await tx.RollbackAsync(cancellationToken);
            return RefreshResult.Fail(SessionTokenFailure.Expired);
        }

        // Phiên đã bị khóa FOR NO KEY UPDATE ở trên; chỉ ghi last_seen_at khi đã cách lần trước >= 5 phút.
        var staleBefore = now - JwtOptions.LastSeenUpdateInterval;
        await db.Sessions
            .Where(s => s.Id == row.SessionId && s.RevokedAt == null && s.LastSeenAt <= staleBefore)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastSeenAt, now), cancellationToken);

        // Đánh dấu token cũ bằng UPDATE có điều kiện để hai request song song không cùng thắng
        // và không cấp token mới nếu phiên vừa bị thu hồi (kể cả qua đường không chạm refresh_tokens).
        var marked = await db.RefreshTokens
            .Where(t => t.Id == row.TokenId && t.UsedAt == null
                && db.Sessions.Any(s => s.Id == t.SessionId && s.RevokedAt == null))
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, now), cancellationToken);

        if (marked == 0)
        {
            var sessionRevoked = await db.Sessions.AsNoTracking()
                .AnyAsync(s => s.Id == row.SessionId && s.RevokedAt != null, cancellationToken);
            if (sessionRevoked)
            {
                await tx.RollbackAsync(cancellationToken);
                return RefreshResult.Fail(SessionTokenFailure.Expired);
            }

            var concurrentReuseResult = await RevokeForReuseInTransactionAsync(row, requestIp, now, cancellationToken);
            await tx.CommitAsync(cancellationToken);
            return concurrentReuseResult;
        }

        var (newRawRefresh, newRefreshExpiresAt, newToken) = BuildRefreshToken(row.SessionId, now, row.SessionAbsoluteExpiresAt);
        db.RefreshTokens.Add(newToken);
        await db.SaveChangesAsync(cancellationToken);

        await db.RefreshTokens
            .Where(t => t.Id == row.TokenId)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ReplacedById, newToken.Id), cancellationToken);

        await tx.CommitAsync(cancellationToken);

        // Giữ nguyên auth_time của phiên để làm mới token không kéo dài ngưỡng xác thực lại 10 phút.
        var (accessToken, accessExpiresAt) = tokenIssuer.Create(row.UserId, row.SessionId, row.SessionAuthTime, now);
        return RefreshResult.Ok(new SessionTokens(row.SessionId, accessToken, accessExpiresAt, newRawRefresh, newRefreshExpiresAt));
    }

    /// <summary>Thu hồi phiên và vô hiệu toàn bộ refresh token chưa dùng; gọi lại vẫn an toàn (idempotent).</summary>
    public async Task LogoutAsync(Guid userId, Guid sessionId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        await db.Sessions
            .Where(s => s.Id == sessionId && s.UserId == userId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, now)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.Logout), cancellationToken);

        await db.RefreshTokens
            .Where(t => t.SessionId == sessionId && t.UsedAt == null
                && db.Sessions.Any(s => s.Id == sessionId && s.UserId == userId))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, now), cancellationToken);

        await tx.CommitAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<ActiveSessionInfo>> ListActiveAsync(
        Guid userId, Guid currentSessionId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var idleCutoff = now - JwtOptions.SessionIdleTimeout;
        var rows = await db.Sessions.AsNoTracking()
            .Where(s => s.UserId == userId
                && s.RevokedAt == null
                && s.AbsoluteExpiresAt > now
                && s.LastSeenAt > idleCutoff)
            .OrderByDescending(s => s.Id == currentSessionId)
            .ThenByDescending(s => s.LastSeenAt)
            .Select(s => new
            {
                s.Id,
                s.UserAgent,
                s.Ip,
                s.CreatedAt,
                s.LastSeenAt,
            })
            .ToListAsync(cancellationToken);

        return [.. rows.Select(s => new ActiveSessionInfo(
            s.Id,
            s.UserAgent,
            s.Ip?.ToString(),
            s.CreatedAt,
            s.LastSeenAt,
            s.Id == currentSessionId))];
    }

    public async Task<bool> RevokeRemoteAsync(Guid userId, Guid sessionId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var revoked = await db.Sessions
            .Where(s => s.Id == sessionId && s.UserId == userId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, now)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.Remote), cancellationToken);

        if (revoked == 0)
        {
            return false;
        }

        await db.RefreshTokens
            .Where(t => t.SessionId == sessionId && t.UsedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, now), cancellationToken);

        await tx.CommitAsync(cancellationToken);
        return true;
    }

    public async Task<int> RevokeOthersAsync(Guid userId, Guid currentSessionId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var revoked = await db.Sessions
            .Where(s => s.UserId == userId && s.Id != currentSessionId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, now)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.LogoutOthers), cancellationToken);

        await db.RefreshTokens
            .Where(t => t.UsedAt == null
                && db.Sessions.Any(s => s.Id == t.SessionId && s.UserId == userId && s.Id != currentSessionId))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, now), cancellationToken);

        await tx.CommitAsync(cancellationToken);
        return revoked;
    }

    public static bool IsSessionExpired(DateTimeOffset lastSeenAt, DateTimeOffset absoluteExpiresAt, DateTimeOffset now) =>
        absoluteExpiresAt <= now || lastSeenAt + JwtOptions.SessionIdleTimeout <= now;

    private async Task<RefreshResult> RevokeForReuseInTransactionAsync(
        RefreshTokenRow row, IPAddress? requestIp, DateTimeOffset now, CancellationToken cancellationToken)
    {
        // Chỉ request đầu tiên thu hồi được phiên mới xếp email cảnh báo (tránh gửi lặp khi đua hoặc TC-153 b).
        var revoked = await db.Sessions
            .Where(s => s.Id == row.SessionId && s.RevokedAt == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.RevokedAt, now)
                .SetProperty(x => x.RevokeReason, SessionRevokeReason.TokenReuse), cancellationToken);

        if (revoked == 0)
        {
            return RefreshResult.Fail(SessionTokenFailure.Expired);
        }

        await db.RefreshTokens
            .Where(t => t.SessionId == row.SessionId && t.UsedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, now), cancellationToken);

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == row.UserId)
            .Select(u => new { u.Email, u.UiLanguage })
            .FirstOrDefaultAsync(cancellationToken);

        if (user is not null)
        {
            emailOutbox.Enqueue(new EmailRequest(
                EmailKind.TokenReuseAlert,
                user.Email,
                user.UiLanguage,
                UserId: row.UserId,
                RequestIp: requestIp,
                Payload: new TokenReuseAlertPayload(row.UserAgent, now)));
            await db.SaveChangesAsync(cancellationToken);
        }

        return RefreshResult.Fail(SessionTokenFailure.Reused);
    }

    private (string RawToken, DateTimeOffset ExpiresAt) CreateRefreshTokenEntity(
        Guid sessionId, DateTimeOffset now, DateTimeOffset absoluteExpiresAt)
    {
        var (raw, expiresAt, entity) = BuildRefreshToken(sessionId, now, absoluteExpiresAt);
        db.RefreshTokens.Add(entity);
        return (raw, expiresAt);
    }

    private static (string RawToken, DateTimeOffset ExpiresAt, RefreshToken Entity) BuildRefreshToken(
        Guid sessionId, DateTimeOffset now, DateTimeOffset absoluteExpiresAt)
    {
        var candidateExpiresAt = now + JwtOptions.RefreshTokenLifetime;
        var expiresAt = candidateExpiresAt < absoluteExpiresAt ? candidateExpiresAt : absoluteExpiresAt;
        var raw = RefreshTokenPrefix + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(RefreshTokenBytes));
        var entity = new RefreshToken
        {
            SessionId = sessionId,
            TokenHash = HashRefreshToken(raw),
            ExpiresAt = expiresAt,
            CreatedAt = now,
        };
        return (raw, expiresAt, entity);
    }

    private static byte[] HashRefreshToken(string rawToken) =>
        SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));

    private static string? NormalizeUserAgent(string? userAgent)
    {
        if (string.IsNullOrWhiteSpace(userAgent))
        {
            return null;
        }

        // Bỏ byte NUL (\0) trước khi cắt độ dài vì cột varchar của PostgreSQL từ chối ký tự này (lỗi 22021).
        var cleaned = userAgent.Replace("\0", "", StringComparison.Ordinal).Trim();
        if (cleaned.Length == 0)
        {
            return null;
        }

        return cleaned.Length <= MaxUserAgentLength ? cleaned : cleaned[..MaxUserAgentLength];
    }

    private sealed record RefreshTokenRow(
        Guid TokenId,
        Guid SessionId,
        DateTimeOffset? UsedAt,
        DateTimeOffset ExpiresAt,
        Guid UserId,
        DateTimeOffset SessionAuthTime,
        DateTimeOffset SessionLastSeenAt,
        DateTimeOffset SessionAbsoluteExpiresAt,
        DateTimeOffset? SessionRevokedAt,
        string? UserAgent);
}
