using LearnOps.Api.Common.Time;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Review.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LearnOps.Api.Modules.Review;

public enum ReviewGradeStatus
{
    Ok,
    NotFound,
    Conflict,
}

public sealed record ReviewGradeOutcome(ReviewGradeStatus Status, GradeReviewResponse? Response = null)
{
    public static readonly ReviewGradeOutcome NotFound = new(ReviewGradeStatus.NotFound);
    public static readonly ReviewGradeOutcome Conflict = new(ReviewGradeStatus.Conflict);
}

/// <summary>Hàng đợi và chấm thẻ FSRS-5 thuần trên PostgreSQL (FR-20, API #69 &amp; #70).</summary>
public sealed class ReviewService(
    LearnOpsDbContext db,
    IEnumerable<IReviewCardSource> sources,
    IActivityLog activityLog,
    TimeProvider time)
{
    public async Task<ReviewDueResponse> GetDueAsync(
        Guid userId,
        int limit,
        ReviewSourceType? sourceTypeFilter,
        Guid? noteId,
        Guid? roadmapId,
        TimeZoneInfo zone,
        CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var (candidates, incompleteErrorLogCount) = await LoadAllCandidatesAsync(userId, cancellationToken);
        var existingCards = await LoadExistingCardMapAsync(userId, cancellationToken);
        var (reviewedToday, newReviewedToday) = await GetTodayCountsAsync(userId, now, zone, cancellationToken);
        var newRemainingToday = Math.Max(0, ReviewPolicy.DailyNewLimit - newReviewedToday);

        var (dueCount, newCount, dueEntries, newEntries) = PartitionCandidates(candidates, existingCards, now);

        var filterKey = sourceTypeFilter is null ? null : ReviewPolicy.FormatSourceType(sourceTypeFilter.Value);
        HashSet<Guid>? noteQuestionIds = noteId is null
            ? null
            : await LoadNoteQuestionIdsAsync(userId, noteId.Value, cancellationToken);

        bool MatchesFilter(ReviewSourceCandidate candidate) =>
            (filterKey is null || candidate.SourceType == filterKey)
            && (roadmapId is null || candidate.RoadmapId == roadmapId)
            && (noteQuestionIds is null
                || (candidate.SourceType == ReviewPolicy.AiQuestionSource && noteQuestionIds.Contains(candidate.SourceId)));

        var filteredDue = dueEntries.Where(e => MatchesFilter(e.Candidate)).ToList();
        var filteredNew = newEntries.Where(MatchesFilter).ToList();

        var selected = new List<ReviewCardDto>(Math.Min(limit, filteredDue.Count + Math.Min(filteredNew.Count, newRemainingToday)));
        foreach (var entry in filteredDue.Take(limit))
        {
            selected.Add(ToCardDto(entry.Candidate, entry.Card, now));
        }

        var remainingSlots = limit - selected.Count;
        if (remainingSlots > 0 && newRemainingToday > 0)
        {
            foreach (var entry in filteredNew.Take(Math.Min(remainingSlots, newRemainingToday)))
            {
                selected.Add(ToCardDto(entry, null, now));
            }
        }

        return new ReviewDueResponse(
            dueCount,
            newCount,
            newRemainingToday,
            incompleteErrorLogCount,
            reviewedToday,
            CountDecks(dueEntries, newEntries),
            selected);
    }

    public async Task<ReviewGradeOutcome> GradeAsync(
        Guid userId,
        GradeReviewCommand command,
        TimeZoneInfo zone,
        CancellationToken cancellationToken = default)
    {
        var sourceKey = ReviewPolicy.FormatSourceType(command.SourceType);
        var targetSource = sources.FirstOrDefault(s => s.SourceType == sourceKey);
        if (targetSource is null)
        {
            return ReviewGradeOutcome.NotFound;
        }

        var targetBatch = await targetSource.LoadCandidatesAsync(userId, noteId: null, cancellationToken);
        var candidate = targetBatch.Candidates.FirstOrDefault(c =>
            c.SourceId == command.SourceId && c.SourceKey == command.SourceKey);
        if (candidate is null)
        {
            return ReviewGradeOutcome.NotFound;
        }

        var now = time.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        var existing = await db.ReviewCards.FirstOrDefaultAsync(
            c => c.UserId == userId
                && c.SourceType == command.SourceType
                && c.SourceId == command.SourceId
                && c.SourceKey == command.SourceKey,
            cancellationToken);

        if (command.Version is null ? existing is not null : existing is null || existing.Version != command.Version.Value)
        {
            return ReviewGradeOutcome.Conflict;
        }

        // Tab cũ còn giữ thẻ mới sau khi đã đủ hạn mức (BR-65): coi như danh sách đã đổi để web tải lại.
        if (existing is null
            && (await GetTodayCountsAsync(userId, now, zone, cancellationToken)).NewReviewedToday >= ReviewPolicy.DailyNewLimit)
        {
            return ReviewGradeOutcome.Conflict;
        }

        var snapshot = existing is null
            ? Fsrs5CardSnapshot.NewCard
            : new Fsrs5CardSnapshot(
                existing.State,
                existing.Stability,
                existing.Difficulty,
                existing.Reps,
                existing.Lapses,
                existing.LastReviewAt);

        var graded = Fsrs5Engine.Grade(snapshot, command.Rating, now);
        ReviewCard card;
        if (existing is null)
        {
            card = new ReviewCard
            {
                UserId = userId,
                SourceType = command.SourceType,
                SourceId = command.SourceId,
                SourceKey = command.SourceKey,
                State = graded.StateAfter,
                Stability = graded.Stability,
                Difficulty = graded.Difficulty,
                Reps = graded.Reps,
                Lapses = graded.Lapses,
                LastReviewAt = now,
                NextReviewAt = graded.NextReviewAt,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.ReviewCards.Add(card);
        }
        else
        {
            card = existing;
            card.State = graded.StateAfter;
            card.Stability = graded.Stability;
            card.Difficulty = graded.Difficulty;
            card.Reps = graded.Reps;
            card.Lapses = graded.Lapses;
            card.LastReviewAt = now;
            card.NextReviewAt = graded.NextReviewAt;
            card.Version += 1;
            card.UpdatedAt = now;
        }

        db.ReviewLogs.Add(new ReviewLog
        {
            UserId = userId,
            ReviewCardId = card.Id,
            Rating = (short)command.Rating,
            StateBefore = graded.StateBefore,
            StateAfter = graded.StateAfter,
            IntervalMinutes = graded.Interval.TotalMinutes,
            ReviewedAt = now,
        });

        // BR-68: không lưu nội dung thẻ vào activity_logs.
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.ReviewCard,
            card.Id,
            ActivityAction.ReviewCompleted,
            After: new
            {
                rating = command.Rating,
                sourceType = sourceKey,
            },
            OccurredAt: now));

        try
        {
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            await transaction.RollbackAsync(cancellationToken);
            return ReviewGradeOutcome.Conflict;
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            await transaction.RollbackAsync(cancellationToken);
            return ReviewGradeOutcome.Conflict;
        }

        // Chấm thẻ không đổi nội dung nguồn, nên dùng lại lô đã đọc ở trên thay vì đọc lần hai.
        var (allCandidates, incompleteErrorLogCount) = await LoadAllCandidatesAsync(userId, cancellationToken, sourceKey, targetBatch);
        var existingCards = await LoadExistingCardMapAsync(userId, cancellationToken);
        var (reviewedToday, newReviewedToday) = await GetTodayCountsAsync(userId, now, zone, cancellationToken);
        var (dueCount, newCount, _, _) = PartitionCandidates(allCandidates, existingCards, now);

        var response = new GradeReviewResponse(
            new GradedReviewCardDto(
                sourceKey,
                card.SourceId,
                card.SourceKey,
                card.Version,
                ReviewPolicy.FormatState(card.State),
                card.NextReviewAt,
                new ReviewIntervalDto(graded.Interval.Value, graded.Interval.Unit)),
            dueCount,
            newCount,
            Math.Max(0, ReviewPolicy.DailyNewLimit - newReviewedToday),
            incompleteErrorLogCount,
            reviewedToday);

        return new ReviewGradeOutcome(ReviewGradeStatus.Ok, response);
    }

    private static List<ReviewDeckDto> CountDecks(
        IReadOnlyList<DueEntry> dueEntries,
        IReadOnlyList<ReviewSourceCandidate> newEntries)
    {
        var due = dueEntries.Where(e => e.Candidate.RoadmapId is not null).CountBy(e => e.Candidate.RoadmapId!.Value).ToDictionary();
        var fresh = newEntries.Where(c => c.RoadmapId is not null).CountBy(c => c.RoadmapId!.Value).ToDictionary();
        return due.Keys.Union(fresh.Keys)
            .Order()
            .Select(id => new ReviewDeckDto(id, due.GetValueOrDefault(id), fresh.GetValueOrDefault(id)))
            .ToList();
    }

    private async Task<(List<ReviewSourceCandidate> Candidates, int IncompleteErrorLogCount)> LoadAllCandidatesAsync(
        Guid userId,
        CancellationToken cancellationToken,
        string? loadedSourceType = null,
        ReviewSourceBatch? loadedBatch = null)
    {
        var candidates = new List<ReviewSourceCandidate>();
        var incompleteErrorLogCount = 0;

        foreach (var source in sources)
        {
            var batch = loadedBatch is not null && source.SourceType == loadedSourceType
                ? loadedBatch
                : await source.LoadCandidatesAsync(userId, noteId: null, cancellationToken);
            candidates.AddRange(batch.Candidates);
            incompleteErrorLogCount += batch.IncompleteErrorLogCount;
        }

        return (candidates, incompleteErrorLogCount);
    }

    private async Task<HashSet<Guid>> LoadNoteQuestionIdsAsync(
        Guid userId,
        Guid noteId,
        CancellationToken cancellationToken)
    {
        var aiSource = sources.FirstOrDefault(s => s.SourceType == ReviewPolicy.AiQuestionSource);
        if (aiSource is null)
        {
            return [];
        }

        var batch = await aiSource.LoadCandidatesAsync(userId, noteId, cancellationToken);
        return batch.Candidates.Select(c => c.SourceId).ToHashSet();
    }

    private async Task<Dictionary<CardKey, ReviewCard>> LoadExistingCardMapAsync(
        Guid userId,
        CancellationToken cancellationToken)
    {
        var rows = await db.ReviewCards.AsNoTracking()
            .Where(c => c.UserId == userId)
            .ToListAsync(cancellationToken);

        return rows.ToDictionary(c => new CardKey(ReviewPolicy.FormatSourceType(c.SourceType), c.SourceId, c.SourceKey));
    }

    private async Task<(int ReviewedToday, int NewReviewedToday)> GetTodayCountsAsync(
        Guid userId,
        DateTimeOffset nowUtc,
        TimeZoneInfo zone,
        CancellationToken cancellationToken)
    {
        var dayStartUtc = StudyDay.GetStudyDayWindow(nowUtc, zone, zone.Id).StartUtc;
        var counts = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.UserId == userId && l.ReviewedAt >= dayStartUtc)
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Total = g.Count(),
                NewCount = g.Count(l => l.StateBefore == ReviewCardState.New),
            })
            .FirstOrDefaultAsync(cancellationToken);

        return counts is null ? (0, 0) : (counts.Total, counts.NewCount);
    }

    private static (
        int DueCount,
        int NewCount,
        List<DueEntry> DueEntries,
        List<ReviewSourceCandidate> NewEntries) PartitionCandidates(
        IReadOnlyList<ReviewSourceCandidate> candidates,
        IReadOnlyDictionary<CardKey, ReviewCard> existingCards,
        DateTimeOffset nowUtc)
    {
        var dueEntries = new List<DueEntry>();
        var newEntries = new List<ReviewSourceCandidate>();

        foreach (var candidate in candidates)
        {
            var key = new CardKey(candidate.SourceType, candidate.SourceId, candidate.SourceKey);
            if (!existingCards.TryGetValue(key, out var card))
            {
                newEntries.Add(candidate);
            }
            else if (card.NextReviewAt <= nowUtc)
            {
                dueEntries.Add(new DueEntry(candidate, card));
            }
        }

        dueEntries.Sort((a, b) =>
        {
            var cmp = a.Card.NextReviewAt.CompareTo(b.Card.NextReviewAt);
            return cmp != 0 ? cmp : a.Card.Id.CompareTo(b.Card.Id);
        });

        newEntries.Sort((a, b) =>
        {
            var cmp = a.CreatedAt.CompareTo(b.CreatedAt);
            if (cmp != 0)
            {
                return cmp;
            }

            cmp = a.SourceId.CompareTo(b.SourceId);
            return cmp != 0 ? cmp : string.CompareOrdinal(a.SourceKey, b.SourceKey);
        });

        return (dueEntries.Count, newEntries.Count, dueEntries, newEntries);
    }

    private static ReviewCardDto ToCardDto(ReviewSourceCandidate candidate, ReviewCard? card, DateTimeOffset nowUtc)
    {
        var snapshot = card is null
            ? Fsrs5CardSnapshot.NewCard
            : new Fsrs5CardSnapshot(
                card.State,
                card.Stability,
                card.Difficulty,
                card.Reps,
                card.Lapses,
                card.LastReviewAt);

        var preview = Fsrs5Engine.PreviewIntervals(snapshot, nowUtc);
        return new ReviewCardDto(
            candidate.SourceType,
            candidate.SourceId,
            candidate.SourceKey,
            card?.Version,
            ReviewPolicy.FormatState(card?.State ?? ReviewCardState.New),
            candidate.Title,
            candidate.Prompt,
            candidate.Answer,
            candidate.ContextTitle,
            card?.NextReviewAt,
            new ReviewPreviewIntervalsDto(
                new ReviewIntervalDto(preview.Again.Value, preview.Again.Unit),
                new ReviewIntervalDto(preview.Hard.Value, preview.Hard.Unit),
                new ReviewIntervalDto(preview.Good.Value, preview.Good.Unit),
                new ReviewIntervalDto(preview.Easy.Value, preview.Easy.Unit)));
    }

    private readonly record struct CardKey(string SourceType, Guid SourceId, string SourceKey);

    private sealed record DueEntry(ReviewSourceCandidate Candidate, ReviewCard Card);
}
