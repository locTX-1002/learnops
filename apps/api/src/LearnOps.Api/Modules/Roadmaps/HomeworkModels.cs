namespace LearnOps.Api.Modules.Roadmaps;

public sealed record HomeworkCriterionRequest(Guid? Id, string? Title, Guid? ItemId);

public sealed record CreateHomeworkRequest(
    string? BriefMd,
    string? HintStartMd,
    string? HintPitfallMd,
    string? SampleMd,
    IReadOnlyList<HomeworkCriterionRequest?>? Criteria);

public sealed class UpdateHomeworkRequest
{
    public PatchValue<string> BriefMd { get; init; }

    public PatchValue<string?> HintStartMd { get; init; }

    public PatchValue<string?> HintPitfallMd { get; init; }

    public PatchValue<string?> SampleMd { get; init; }

    public PatchValue<string?> SubmissionUrl { get; init; }

    /// <summary>Danh sách đầy đủ: thiếu tiêu chí nào là xóa tiêu chí đó, không có id là thêm mới.</summary>
    public PatchValue<IReadOnlyList<HomeworkCriterionRequest?>> Criteria { get; init; }

    public int? Version { get; init; }
}

public sealed record TickCriterionRequest(bool? IsMet);

public sealed record SubmitHomeworkRequest(string? SubmissionUrl, int? Version);

public sealed record HomeworkCriterionResponse(Guid Id, string Title, bool IsMet, Guid? ItemId, string? ItemTitle);

public sealed record HomeworkResponse(
    Guid Id,
    Guid WeekId,
    int WeekPosition,
    string? WeekName,
    Guid RoadmapId,
    string BriefMd,
    string? HintStartMd,
    string? HintPitfallMd,
    string? SampleMd,
    string? SubmissionUrl,
    DateTimeOffset? SubmittedAt,
    int Version,
    IReadOnlyList<HomeworkCriterionResponse> Criteria);

/// <summary>Bản rút gọn đi kèm tuần ở trang lộ trình và Tổng quan.</summary>
public sealed record WeekHomeworkResponse(Guid Id, bool IsSubmitted);

public sealed record DeleteHomeworkResponse(Guid BatchId, DateTimeOffset UndoExpiresAt);

/// <summary>Nội dung đã kiểm và chuẩn hóa. Trường chưa đặt thì giữ giá trị cũ.</summary>
public sealed record HomeworkPatch(
    PatchValue<string> BriefMd,
    PatchValue<string?> HintStartMd,
    PatchValue<string?> HintPitfallMd,
    PatchValue<string?> SampleMd,
    PatchValue<string?> SubmissionUrl,
    PatchValue<IReadOnlyList<CriterionDraft>> Criteria);

public sealed record CriterionDraft(Guid? Id, string Title, Guid? ItemId);

public enum HomeworkStatus
{
    Ok,
    NotFound,
    Conflict,
    AlreadyExists,
    InvalidCriterion,
    LinkRequired,
    CriteriaNotMet,
}

public sealed record HomeworkResult(HomeworkStatus Status, HomeworkResponse? Homework = null, int? CurrentVersion = null)
{
    public static readonly HomeworkResult NotFound = new(HomeworkStatus.NotFound);

    public static HomeworkResult Conflict(int currentVersion) => new(HomeworkStatus.Conflict, CurrentVersion: currentVersion);
}

internal sealed record HomeworkSnapshot(Guid WeekId, int CriteriaCount);
