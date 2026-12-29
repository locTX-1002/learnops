namespace LearnOps.Api.Modules.Roadmaps;

public sealed record TodayResponse(
    string StudyDate,
    string Timezone,
    DateTimeOffset DayStartUtc,
    DateTimeOffset DayEndUtc,
    int DailyGoal,
    TodayProgressResponse Progress,
    TodayTasksResponse Tasks);

public sealed record TodayProgressResponse(
    int CompletedCount,
    int ItemsDone,
    int HomeworksSubmitted,
    int ReviewsCompleted,
    bool GoalReached);

public sealed record TodayTasksResponse(
    TodayReviewTaskResponse? Review,
    TodayContinueTaskResponse? ContinueLearning,
    TodayOldErrorTaskResponse? OldError);

public sealed record TodayReviewTaskResponse(
    int DueCount,
    string? FirstCardTitle,
    bool DoneToday);

public sealed record TodayContinueTaskResponse(
    string Type,
    Guid Id,
    string? Title,
    Guid RoadmapId,
    string RoadmapTitle,
    int WeekPosition,
    bool DoneToday);

public sealed record TodayOldErrorTaskResponse(
    Guid Id,
    string Symptom,
    DateTimeOffset CreatedAt,
    bool DoneToday);
