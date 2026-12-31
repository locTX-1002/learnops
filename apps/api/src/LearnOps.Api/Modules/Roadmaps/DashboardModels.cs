namespace LearnOps.Api.Modules.Roadmaps;

public sealed record DashboardResponse(
    IReadOnlyList<DashboardRoadmapResponse> Roadmaps,
    int ErrorLogsLast7Days,
    DashboardStudyActivityResponse? StudyActivity = null);

public sealed record DashboardStudyActivityResponse(
    int CurrentStreakDays,
    int LongestStreakDays,
    int ActiveDaysLast84Days,
    int ActionsLast7Days,
    IReadOnlyList<DashboardStudyDayResponse> Days);

public sealed record DashboardStudyDayResponse(string Date, int Count);

public sealed record DashboardRoadmapResponse(
    Guid Id,
    string Title,
    int? Percent,
    int DoneCount,
    int TotalCount,
    string? TemplateId,
    string Status,
    NextStepResponse? NextStep,
    DashboardCurrentWeekResponse? CurrentWeek,
    IReadOnlyList<DashboardWeekResponse> Weeks);

public sealed record DashboardCurrentWeekResponse(
    Guid Id,
    int Position,
    string? Name,
    WeekHomeworkResponse? Homework,
    IReadOnlyList<DashboardCurrentWeekItemResponse> Items);

public sealed record DashboardCurrentWeekItemResponse(
    Guid Id,
    string Title,
    string Status,
    int Version,
    int NoteCount,
    int ErrorLogCount);

public sealed record DashboardWeekResponse(
    Guid Id,
    int Position,
    string? Name,
    string State,
    int? Percent,
    int DoneCount,
    int TotalCount);

public sealed record DashboardActivityResponse(
    string TimeZone,
    string StartDate,
    string EndDate,
    int TotalActions,
    int ActiveDays,
    int CurrentStreak,
    int LongestStreak,
    IReadOnlyList<DashboardActivityDayResponse> Days);

public sealed record DashboardActivityDayResponse(
    string Date,
    int Count,
    int Lessons,
    int Reviews,
    int Plays);
