using System.Globalization;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Ai;

/// <summary>Quản lý hạn mức token/ngày (UTC+7), ước lượng câu hỏi và cờ tạm ngưng toàn hệ thống (FR-08, BR-11, BR-12).</summary>
public sealed class AiQuotaService(LearnOpsDbContext db, AiOptions options, TimeProvider time, ILogger<AiQuotaService> logger)
{
    public const string PausedUntilFlagKey = "ai_paused_until";
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public static DateOnly CurrentVietnamDate(DateTimeOffset utcNow) =>
        DateOnly.FromDateTime(utcNow.ToOffset(VietnamOffset).DateTime);

    public static int EstimateTokens(string text) => EstimateTokens(text.Length);

    public static int EstimateTokens(int length) => Math.Max(1, (int)Math.Ceiling(length / 3.0));

    public static int ComputeQuestionCount(string text)
    {
        var words = text.Split([' ', '\t', '\r', '\n'], StringSplitOptions.RemoveEmptyEntries).Length;
        var rounded = (int)Math.Round(words / 300.0, MidpointRounding.AwayFromZero);
        return Math.Clamp(rounded, 3, 10);
    }

    public static int ComputePercent(int tokens, int limit) =>
        limit <= 0 ? 100 : Math.Min(100, (int)Math.Round(tokens * 100.0 / limit, MidpointRounding.AwayFromZero));

    public async Task<DateTimeOffset?> GetPausedUntilAsync(CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var raw = await db.SystemFlags.AsNoTracking()
            .Where(f => f.Key == PausedUntilFlagKey)
            .Select(f => f.Value)
            .FirstOrDefaultAsync(cancellationToken);

        if (raw is not null
            && DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var until)
            && until > now)
        {
            return until;
        }

        return null;
    }

    public async Task<DateTimeOffset> TripGlobalPauseAsync(CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var until = now.AddMinutes(options.PauseMinutes);
        var value = until.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO system_flags (key, value, updated_at)
            VALUES ({PausedUntilFlagKey}, {value}, {now})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
            """,
            cancellationToken);

        logger.LogWarning("AI temporarily paused globally until {PausedUntil} due to upstream 429.", value);
        return until;
    }

    public async Task<int> GetTokensUsedTodayAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var today = CurrentVietnamDate(time.GetUtcNow());
        return await db.AiUsageDaily.AsNoTracking()
            .Where(u => u.UserId == userId && u.UsageDate == today)
            .Select(u => (int?)u.TokensUsed)
            .FirstOrDefaultAsync(cancellationToken) ?? 0;
    }

    public async Task RecordUsageAsync(Guid userId, int totalTokens, CancellationToken cancellationToken = default)
    {
        if (totalTokens <= 0)
        {
            return;
        }

        var today = CurrentVietnamDate(time.GetUtcNow());
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO ai_usage_daily (user_id, usage_date, tokens_used)
            VALUES ({userId}, {today}, {totalTokens})
            ON CONFLICT (user_id, usage_date) DO UPDATE
                SET tokens_used = ai_usage_daily.tokens_used + EXCLUDED.tokens_used
            """,
            cancellationToken);
    }
}
