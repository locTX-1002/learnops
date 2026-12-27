namespace LearnOps.Api.Modules.Platform.Ops;

public enum JobKind
{
    Cleanup,
    Backup,
}

/// <summary>Kết quả một lần chạy job nền hoặc sao lưu, chỉ thêm khi chạy xong (NFR-10). Không chứa dữ liệu người dùng.</summary>
public sealed class JobRun
{
    /// <summary>Độ dài cột job_runs.failed_steps.</summary>
    public const int MaxFailedStepsLength = 500;

    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required JobKind Job { get; init; }

    public required DateTimeOffset StartedAt { get; init; }

    public required DateTimeOffset FinishedAt { get; init; }

    public required bool Succeeded { get; init; }

    /// <summary>Tên các bước lỗi; null khi và chỉ khi thành công.</summary>
    public string? FailedSteps { get; init; }

    public static JobRun Finish(JobKind job, DateTimeOffset startedAt, DateTimeOffset finishedAt, IReadOnlyCollection<string> failedSteps)
    {
        var steps = string.Join(", ", failedSteps);
        return new JobRun
        {
            Job = job,
            StartedAt = startedAt,
            // Đồng hồ máy có thể bị chỉnh lùi giữa chừng; DB từ chối dòng kết thúc trước khi bắt đầu.
            FinishedAt = finishedAt < startedAt ? startedAt : finishedAt,
            Succeeded = failedSteps.Count == 0,
            FailedSteps = failedSteps.Count == 0 ? null
                : steps.Length <= MaxFailedStepsLength ? steps : steps[..MaxFailedStepsLength],
        };
    }
}
