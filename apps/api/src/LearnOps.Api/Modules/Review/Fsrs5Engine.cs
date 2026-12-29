namespace LearnOps.Api.Modules.Review;

public readonly record struct Fsrs5CardSnapshot(
    ReviewCardState State,
    double Stability,
    double Difficulty,
    int Reps,
    int Lapses,
    DateTimeOffset? LastReviewAt)
{
    public static Fsrs5CardSnapshot NewCard { get; } = new(ReviewCardState.New, 0.0, 0.0, 0, 0, null);
}

public readonly record struct Fsrs5Interval(int Value, string Unit)
{
    public const string MinuteUnit = "minute";
    public const string DayUnit = "day";

    public int TotalMinutes => Unit == DayUnit ? Value * 1440 : Value;
}

public readonly record struct Fsrs5GradeResult(
    ReviewCardState StateBefore,
    ReviewCardState StateAfter,
    double Stability,
    double Difficulty,
    int Reps,
    int Lapses,
    DateTimeOffset NextReviewAt,
    Fsrs5Interval Interval);

public readonly record struct Fsrs5PreviewIntervals(
    Fsrs5Interval Again,
    Fsrs5Interval Hard,
    Fsrs5Interval Good,
    Fsrs5Interval Easy);

/// <summary>
/// Động cơ FSRS-5 thuần với 19 trọng số mặc định chính thức (FR-20, BR-66).
/// PreviewIntervals và Grade luôn đi qua cùng một hàm để khớp 100% và đảm bảo 1 &lt; 2 &lt; 3 &lt; 4.
/// </summary>
public static class Fsrs5Engine
{
    public const double DesiredRetention = 0.9;
    public const double Decay = -0.5;
    public const double Factor = 19.0 / 81.0;

    private const double MinStabilityDays = 0.01;
    private const double MaxStabilityDays = 36500.0;
    private const double MinDifficulty = 1.0;
    private const double MaxDifficulty = 10.0;
    private const int MinutesPerDay = 1440;
    private const int AgainIntervalMinutes = 10;
    private const int MinIntraDayStepMinutes = 10;

    public static readonly IReadOnlyList<double> DefaultWeights =
    [
        0.40255, 1.18385, 3.173, 15.69105,
        7.1949, 0.5345, 1.4604, 0.0046,
        1.54575, 0.1192, 1.01925, 1.9395,
        0.11, 0.29605, 2.2698, 0.2315,
        2.9898, 0.51655, 0.6621,
    ];

    public static Fsrs5GradeResult Grade(Fsrs5CardSnapshot card, int rating, DateTimeOffset nowUtc)
    {
        if (rating is < 1 or > 4)
        {
            throw new ArgumentOutOfRangeException(nameof(rating), rating, "rating must be 1..4.");
        }

        var outcomes = ComputeMonotonicOutcomes(card, nowUtc);
        return outcomes[rating - 1];
    }

    public static Fsrs5PreviewIntervals PreviewIntervals(Fsrs5CardSnapshot card, DateTimeOffset nowUtc)
    {
        var outcomes = ComputeMonotonicOutcomes(card, nowUtc);
        return new(
            outcomes[0].Interval,
            outcomes[1].Interval,
            outcomes[2].Interval,
            outcomes[3].Interval);
    }

    public static double InitialStability(int rating) => DefaultWeights[rating - 1];

    public static double InitialDifficulty(int rating)
    {
        var w = DefaultWeights;
        return ClampDifficulty(w[4] - Math.Exp(w[5] * (rating - 1)) + 1.0);
    }

    public static double Retrievability(double elapsedDays, double stability)
    {
        var safeStability = Math.Max(MinStabilityDays, stability);
        return Math.Pow(1.0 + Factor * Math.Max(0.0, elapsedDays) / safeStability, Decay);
    }

    public static double NextIntervalDays(double stability)
    {
        var raw = (stability / Factor) * (Math.Pow(DesiredRetention, 1.0 / Decay) - 1.0);
        return Math.Clamp(raw, 1.0 / MinutesPerDay, MaxStabilityDays);
    }

    private static Fsrs5GradeResult[] ComputeMonotonicOutcomes(Fsrs5CardSnapshot card, DateTimeOffset nowUtc)
    {
        var results = new Fsrs5GradeResult[4];
        for (var i = 0; i < 4; i++)
        {
            results[i] = ComputeRawOutcome(card, i + 1, nowUtc);
        }

        // Bất biến đơn điệu bắt buộc trên mọi trạng thái thẻ sau khi làm tròn phút/ngày.
        for (var i = 1; i < 4; i++)
        {
            var prev = results[i - 1].Interval;
            var curr = results[i].Interval;
            if (curr.TotalMinutes > prev.TotalMinutes)
            {
                continue;
            }

            Fsrs5Interval bumped;
            if (prev.Unit == Fsrs5Interval.MinuteUnit && prev.Value + MinIntraDayStepMinutes < MinutesPerDay)
            {
                bumped = new Fsrs5Interval(prev.Value + MinIntraDayStepMinutes, Fsrs5Interval.MinuteUnit);
            }
            else if (prev.Unit == Fsrs5Interval.MinuteUnit)
            {
                bumped = new Fsrs5Interval(1, Fsrs5Interval.DayUnit);
            }
            else
            {
                bumped = new Fsrs5Interval(Math.Min(prev.Value + 1, (int)MaxStabilityDays), Fsrs5Interval.DayUnit);
            }

            results[i] = results[i] with
            {
                Interval = bumped,
                NextReviewAt = nowUtc.AddMinutes(bumped.TotalMinutes),
            };
        }

        return results;
    }

    private static Fsrs5GradeResult ComputeRawOutcome(Fsrs5CardSnapshot card, int rating, DateTimeOffset nowUtc)
    {
        var stateBefore = card.State;
        var reps = card.Reps + 1;
        var lapses = card.Lapses;

        double nextStability;
        double nextDifficulty;
        ReviewCardState stateAfter;

        if (stateBefore == ReviewCardState.New || card.Stability <= 0.0 || card.Difficulty <= 0.0)
        {
            nextStability = ClampStability(InitialStability(rating));
            nextDifficulty = InitialDifficulty(rating);
            stateAfter = rating == 1 ? ReviewCardState.Learning : ReviewCardState.Review;
        }
        else
        {
            var elapsedDays = card.LastReviewAt is null
                ? 0.0
                : Math.Max(0.0, (nowUtc - card.LastReviewAt.Value).TotalDays);

            nextDifficulty = UpdateDifficulty(card.Difficulty, rating);

            if (card.LastReviewAt is not null && elapsedDays < 1.0)
            {
                nextStability = ClampStability(ShortTermStability(card.Stability, rating));
            }
            else
            {
                var retrievability = Retrievability(elapsedDays, card.Stability);
                nextStability = rating == 1
                    ? ClampStability(ForgetStability(card.Difficulty, card.Stability, retrievability))
                    : ClampStability(RecallStability(card.Difficulty, card.Stability, retrievability, rating));
            }

            if (rating == 1)
            {
                if (stateBefore == ReviewCardState.Review)
                {
                    lapses++;
                    stateAfter = ReviewCardState.Relearning;
                }
                else
                {
                    stateAfter = stateBefore;
                }
            }
            else
            {
                stateAfter = ReviewCardState.Review;
            }
        }

        // BR-66: mức Quên luôn hẹn lại sau 10 phút để hỏi lại trong cùng buổi học; độ bền và độ khó vẫn theo FSRS-5.
        var interval = rating == 1
            ? new Fsrs5Interval(AgainIntervalMinutes, Fsrs5Interval.MinuteUnit)
            : ToInterval(NextIntervalDays(nextStability));
        return new Fsrs5GradeResult(
            stateBefore,
            stateAfter,
            nextStability,
            nextDifficulty,
            reps,
            lapses,
            nowUtc.AddMinutes(interval.TotalMinutes),
            interval);
    }

    private static double UpdateDifficulty(double difficulty, int rating)
    {
        var w = DefaultWeights;
        var deltaD = -w[6] * (rating - 3);
        var damped = difficulty + deltaD * (10.0 - difficulty) / 9.0;
        var meanReverted = w[7] * InitialDifficulty(4) + (1.0 - w[7]) * damped;
        return ClampDifficulty(meanReverted);
    }

    private static double ShortTermStability(double stability, int rating)
    {
        var w = DefaultWeights;
        return stability * Math.Exp(w[17] * (rating - 3 + w[18]));
    }

    private static double RecallStability(double difficulty, double stability, double retrievability, int rating)
    {
        var w = DefaultWeights;
        var hardPenalty = rating == 2 ? w[15] : 1.0;
        var easyBonus = rating == 4 ? w[16] : 1.0;
        return stability * (
            Math.Exp(w[8])
            * (11.0 - difficulty)
            * Math.Pow(stability, -w[9])
            * (Math.Exp(w[10] * (1.0 - retrievability)) - 1.0)
            * hardPenalty
            * easyBonus
            + 1.0);
    }

    private static double ForgetStability(double difficulty, double stability, double retrievability)
    {
        var w = DefaultWeights;
        var computed = w[11]
            * Math.Pow(difficulty, -w[12])
            * (Math.Pow(stability + 1.0, w[13]) - 1.0)
            * Math.Exp(w[14] * (1.0 - retrievability));
        return Math.Min(stability, computed);
    }

    private static Fsrs5Interval ToInterval(double days)
    {
        if (days < 1.0)
        {
            var minutes = Math.Clamp((int)Math.Round(days * MinutesPerDay, MidpointRounding.AwayFromZero), 1, MinutesPerDay - 1);
            return new Fsrs5Interval(minutes, Fsrs5Interval.MinuteUnit);
        }

        var roundedDays = Math.Clamp((int)Math.Round(days, MidpointRounding.AwayFromZero), 1, (int)MaxStabilityDays);
        return new Fsrs5Interval(roundedDays, Fsrs5Interval.DayUnit);
    }

    private static double ClampStability(double value) => Math.Clamp(value, MinStabilityDays, MaxStabilityDays);

    private static double ClampDifficulty(double value) => Math.Clamp(value, MinDifficulty, MaxDifficulty);
}
