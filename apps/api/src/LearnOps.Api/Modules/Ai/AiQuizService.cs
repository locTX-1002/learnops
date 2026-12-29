using LearnOps.Api.Common.Errors;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LearnOps.Api.Modules.Ai;

public sealed record AiStatusResponse(
    bool Consented,
    bool Enabled,
    int DailyLimitTokens,
    int TokensUsedToday,
    int UsedPercent,
    DateTimeOffset? PausedUntil,
    bool RegionBlocked,
    bool Configured);

public sealed record UpdateAiSettingsRequest(bool? AcceptConsent, bool? Enabled);

public sealed record AiQuestionResponse(Guid Id, int Position, string Question, string Answer, string Citation);

public sealed record AiQuestionSetResponse(
    Guid Id,
    int NoteRowVersion,
    bool IsNoteModified,
    string Provider,
    string Model,
    string PromptVersion,
    string Language,
    string Status,
    int? InputTokens,
    int? OutputTokens,
    DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt,
    IReadOnlyList<AiQuestionResponse> Questions);

public sealed record AiQuizOutcome(
    ApiError? Error,
    AiQuestionSetResponse? Set,
    string? Reason = null,
    int? RetryAfterSeconds = null);

public sealed record AiChatRequest(string? Message, string? ContextText, string? Mode);

/// <summary>Nghiệp vụ sinh câu hỏi ôn tập từ ghi chú bằng AI (FR-08, BR-10, BR-11, BR-12).</summary>
public sealed class AiQuizService(
    LearnOpsDbContext db,
    INoteContentReader notes,
    AiQuotaService quota,
    IAiServiceClient client,
    AiOptions options,
    TimeProvider time)
{
    public static readonly TimeSpan StalePendingThreshold = TimeSpan.FromMinutes(10);

    public async Task<AiStatusResponse?> GetStatusAsync(Guid userId, bool regionBlocked, CancellationToken cancellationToken = default)
    {
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.AiConsentAt, u.AiEnabled })
            .FirstOrDefaultAsync(cancellationToken);
        if (user is null)
        {
            return null;
        }

        var used = await quota.GetTokensUsedTodayAsync(userId, cancellationToken);
        var pausedUntil = await quota.GetPausedUntilAsync(cancellationToken);

        return new AiStatusResponse(
            user.AiConsentAt is not null,
            user.AiEnabled,
            options.DailyTokenLimit,
            used,
            AiQuotaService.ComputePercent(used, options.DailyTokenLimit),
            pausedUntil,
            regionBlocked,
            options.IsConfigured);
    }

    public async Task<bool> UpdateSettingsAsync(
        Guid userId, UpdateAiSettingsRequest request, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var updated = await db.Users
            .Where(u => u.Id == userId)
            .ExecuteUpdateAsync(s =>
            {
                if (request.AcceptConsent == true)
                {
                    s.SetProperty(u => u.AiConsentAt, now);
                }

                if (request.Enabled is { } enabled)
                {
                    s.SetProperty(u => u.AiEnabled, enabled);
                }

                s.SetProperty(u => u.UpdatedAt, now);
            }, cancellationToken);

        return updated > 0;
    }

    public async Task<IReadOnlyList<AiQuestionSetResponse>?> ListForNoteAsync(
        Guid userId, Guid noteId, CancellationToken cancellationToken = default)
    {
        var note = await notes.GetActiveNoteAsync(userId, noteId, cancellationToken);
        if (note is null)
        {
            return null;
        }

        var sets = await db.AiQuestionSets.AsNoTracking()
            .Where(s => s.UserId == userId && s.NoteId == noteId)
            .OrderByDescending(s => s.CreatedAt)
            .ThenByDescending(s => s.Id)
            .ToListAsync(cancellationToken);

        if (sets.Count == 0)
        {
            return [];
        }

        var setIds = sets.Select(s => s.Id).ToArray();
        var questions = await db.AiQuestions.AsNoTracking()
            .Where(q => setIds.Contains(q.QuestionSetId))
            .OrderBy(q => q.Position)
            .ThenBy(q => q.Id)
            .ToListAsync(cancellationToken);

        var bySet = questions.ToLookup(q => q.QuestionSetId);
        return [.. sets.Select(s => ToResponse(s, note.RowVersion, [.. bySet[s.Id]]))];
    }

    public async Task<AiQuizOutcome> GenerateForNoteAsync(
        Guid userId,
        Guid noteId,
        bool regionBlocked,
        string? correlationId,
        CancellationToken cancellationToken = default)
    {
        if (regionBlocked)
        {
            return new AiQuizOutcome(ApiError.AiRegionBlocked, null);
        }

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.AiConsentAt, u.AiEnabled, u.UiLanguage })
            .FirstOrDefaultAsync(cancellationToken);
        if (user is null)
        {
            return new AiQuizOutcome(ApiError.Unauthenticated, null);
        }

        if (user.AiConsentAt is null)
        {
            return new AiQuizOutcome(ApiError.AiConsentRequired, null);
        }

        if (!user.AiEnabled)
        {
            return new AiQuizOutcome(ApiError.AiDisabled, null);
        }

        var pausedUntil = await quota.GetPausedUntilAsync(cancellationToken);
        if (pausedUntil is not null)
        {
            var retry = Math.Max(1, (int)Math.Ceiling((pausedUntil.Value - time.GetUtcNow()).TotalSeconds));
            return new AiQuizOutcome(ApiError.AiPaused, null, pausedUntil.Value.ToString("O"), retry);
        }

        var note = await notes.GetActiveNoteAsync(userId, noteId, cancellationToken);
        if (note is null)
        {
            return new AiQuizOutcome(ApiError.NotFound, null);
        }

        var noteText = string.IsNullOrWhiteSpace(note.Title) ? note.ContentMd : $"{note.Title}\n\n{note.ContentMd}";
        var estimatedInput = AiQuotaService.EstimateTokens(noteText);
        if (estimatedInput > options.MaxInputTokens)
        {
            return new AiQuizOutcome(ApiError.PayloadTooLarge, null);
        }

        var now = time.GetUtcNow();
        var staleCutoff = now - StalePendingThreshold;

        // Đánh dấu các lần sinh bị treo quá 10 phút sang failed để không khóa vĩnh viễn (FR-08).
        await db.AiQuestionSets
            .Where(s => s.UserId == userId && s.NoteId == noteId && s.Status == "pending" && s.CreatedAt < staleCutoff)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.Status, "failed")
                .SetProperty(x => x.CompletedAt, now), cancellationToken);

        var hasActivePending = await db.AiQuestionSets.AsNoTracking()
            .AnyAsync(s => s.UserId == userId && s.NoteId == noteId && s.Status == "pending", cancellationToken);
        if (hasActivePending)
        {
            return new AiQuizOutcome(ApiError.AiGenerationInProgress, null);
        }

        var usedToday = await quota.GetTokensUsedTodayAsync(userId, cancellationToken);
        var estimatedTotal = estimatedInput + 600;
        if (usedToday + estimatedTotal > options.DailyTokenLimit)
        {
            var neededPct = AiQuotaService.ComputePercent(estimatedTotal, options.DailyTokenLimit);
            var remainingPct = Math.Max(0, 100 - AiQuotaService.ComputePercent(usedToday, options.DailyTokenLimit));
            return new AiQuizOutcome(ApiError.AiQuotaExceeded, null, $"need:{neededPct},remaining:{remainingPct}");
        }

        var questionCount = AiQuotaService.ComputeQuestionCount(noteText);
        var set = new AiQuestionSet
        {
            UserId = userId,
            NoteId = noteId,
            NoteRowVersion = note.RowVersion,
            Provider = options.Provider,
            Model = "pending",
            PromptVersion = options.PromptVersion,
            Language = user.UiLanguage == Common.UiLanguage.En ? "en" : "vi",
            Status = "pending",
            CreatedAt = now,
        };
        db.AiQuestionSets.Add(set);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Hai lần bấm cùng lúc đều qua bước kiểm ở trên; index duy nhất trên lần đang chạy giữ lại một.
            return new AiQuizOutcome(ApiError.AiGenerationInProgress, null);
        }

        try
        {
            var result = await client.GenerateQuizAsync(noteText, questionCount, correlationId, cancellationToken);
            var finishedAt = time.GetUtcNow();

            await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);
            set.Status = "done";
            set.Model = result.Model.Length <= 80 ? result.Model : result.Model[..80];
            set.InputTokens = result.Usage.InputTokens;
            set.OutputTokens = result.Usage.OutputTokens;
            set.CompletedAt = finishedAt;

            var entities = result.Questions
                .Select((q, index) => new AiQuestion
                {
                    QuestionSetId = set.Id,
                    Position = index + 1,
                    Question = q.Question,
                    Answer = q.Answer,
                    Citation = q.Citation,
                })
                .ToList();
            db.AiQuestions.AddRange(entities);
            await db.SaveChangesAsync(cancellationToken);

            // Chỉ trừ token thật sau khi nhà cung cấp trả kết quả thành công (BR-12).
            await quota.RecordUsageAsync(userId, result.Usage.TotalTokens, cancellationToken);
            await tx.CommitAsync(cancellationToken);

            return new AiQuizOutcome(null, ToResponse(set, note.RowVersion, entities));
        }
        catch (AiUpstreamException ex)
        {
            set.Status = "failed";
            set.CompletedAt = time.GetUtcNow();
            await db.SaveChangesAsync(CancellationToken.None);

            if (ex.IsRateLimited)
            {
                var until = await quota.TripGlobalPauseAsync(CancellationToken.None);
                var retry = Math.Max(1, (int)Math.Ceiling((until - time.GetUtcNow()).TotalSeconds));
                return new AiQuizOutcome(ApiError.AiPaused, null, until.ToString("O"), retry);
            }

            return new AiQuizOutcome(ApiError.AiUnavailable, null);
        }
        catch
        {
            // Lỗi lạ (DB ngắt, kết quả không lưu được): không để lần này treo "đang soạn" 10 phút.
            db.ChangeTracker.Clear();
            await db.AiQuestionSets.Where(s => s.Id == set.Id && s.Status == "pending")
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.Status, "failed")
                    .SetProperty(x => x.CompletedAt, time.GetUtcNow()), CancellationToken.None);
            throw;
        }
    }

    private static AiQuestionSetResponse ToResponse(
        AiQuestionSet set, int currentNoteRowVersion, IReadOnlyList<AiQuestion> questions) => new(
        set.Id,
        set.NoteRowVersion,
        set.NoteRowVersion != currentNoteRowVersion,
        set.Provider,
        set.Model,
        set.PromptVersion,
        set.Language,
        set.Status,
        set.InputTokens,
        set.OutputTokens,
        set.CreatedAt,
        set.CompletedAt,
        [.. questions.Select(q => new AiQuestionResponse(q.Id, q.Position, q.Question, q.Answer, q.Citation))]);
}
