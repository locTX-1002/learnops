using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Platform.Ops;

/// <summary>Tìm vấn đề vận hành và xếp email cho Lộc, tối đa một email gộp mỗi ngày (NFR-10). API và job dùng chung.</summary>
public sealed class OpsAlertService(
    LearnOpsDbContext db, IEmailOutbox outbox, IOptions<OpsAlertOptions> options, TimeProvider time, ILogger<OpsAlertService> logger)
{
    private const long AlertLockKey = 0x4C4F_4F50_5341_4C52; // "LOOPSALR"

    /// <summary>Phần API kiểm khi có request: chỉ đọc job_runs. Job không tự báo được là mình đã ngừng.</summary>
    public async Task<bool> CheckFromApiAsync(CancellationToken cancellationToken) =>
        await EnqueueAsync([.. await FindFailingJobsAsync(cancellationToken), .. await FindOverdueJobsAsync(cancellationToken)], cancellationToken);

    /// <summary>Phần job kiểm mỗi lần chạy, sau khi đã ghi kết quả của chính lần chạy đó.</summary>
    public async Task<bool> CheckFromJobAsync(CancellationToken cancellationToken) =>
        await EnqueueAsync(
            [
                .. await FindFailingJobsAsync(cancellationToken),
                .. await FindUsageAsync(cancellationToken),
                .. await FindFailedEmailsAsync(cancellationToken),
            ],
            cancellationToken);

    private async Task<List<OpsIssue>> FindFailingJobsAsync(CancellationToken cancellationToken)
    {
        var issues = new List<OpsIssue>();
        foreach (var (job, kind) in new[] { (JobKind.Cleanup, OpsIssueKind.JobFailing), (JobKind.Backup, OpsIssueKind.BackupFailing) })
        {
            var latest = await db.JobRuns.Where(x => x.Job == job)
                .OrderByDescending(x => x.FinishedAt).ThenByDescending(x => x.Id)
                .Take(OpsAlertPolicy.FailuresInARow)
                .Select(x => x.Succeeded)
                .ToListAsync(cancellationToken);
            if (latest.Count == OpsAlertPolicy.FailuresInARow && latest.TrueForAll(succeeded => !succeeded))
            {
                issues.Add(new OpsIssue(kind, OpsAlertPolicy.FailuresInARow));
            }
        }

        return issues;
    }

    private async Task<List<OpsIssue>> FindOverdueJobsAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var issues = new List<OpsIssue>();

        // Chưa có dòng nào nghĩa là chưa triển khai lịch chạy, không phải job đã ngừng.
        var lastRun = await db.JobRuns.Where(x => x.Job == JobKind.Cleanup)
            .MaxAsync(x => (DateTimeOffset?)x.FinishedAt, cancellationToken);
        if (now - lastRun is { } silence && silence > OpsAlertPolicy.JobMaxSilence)
        {
            issues.Add(new OpsIssue(OpsIssueKind.JobStopped, (long)silence.TotalHours));
        }

        // Chưa lần nào thành công thì tính từ lần chạy đầu tiên còn lưu.
        var backups = db.JobRuns.Where(x => x.Job == JobKind.Backup);
        var lastBackup = await backups.Where(x => x.Succeeded).MaxAsync(x => (DateTimeOffset?)x.FinishedAt, cancellationToken)
            ?? await backups.MinAsync(x => (DateTimeOffset?)x.FinishedAt, cancellationToken);
        if (now - lastBackup is { } age && age > OpsAlertPolicy.BackupMaxAge)
        {
            issues.Add(new OpsIssue(OpsIssueKind.BackupStale, (long)age.TotalHours));
        }

        return issues;
    }

    private async Task<List<OpsIssue>> FindUsageAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var size = await db.Database
            .SqlQuery<long>($"""SELECT pg_database_size(current_database()) AS "Value" """)
            .SingleAsync(cancellationToken);
        var today = EmailQuota.StartOfDay(now);
        var month = new DateTimeOffset(now.UtcDateTime.Year, now.UtcDateTime.Month, 1, 0, 0, 0, TimeSpan.Zero);
        var sent = db.EmailOutbox.Where(x => x.Status == EmailStatus.Sent);

        var issues = new List<OpsIssue>();
        AddIfOver(OpsIssueKind.DatabaseNearLimit, size, options.Value.DatabaseLimitBytes);
        AddIfOver(OpsIssueKind.DailyEmailsNearLimit, await sent.LongCountAsync(x => x.SentAt >= today, cancellationToken), EmailPolicy.DailyLimit);
        AddIfOver(OpsIssueKind.MonthlyEmailsNearLimit, await sent.LongCountAsync(x => x.SentAt >= month, cancellationToken), EmailPolicy.MonthlyLimit);
        return issues;

        void AddIfOver(OpsIssueKind kind, long used, long limit)
        {
            if (OpsAlertPolicy.IsOverUsage(used, limit))
            {
                issues.Add(new OpsIssue(kind, used * 100 / limit));
            }
        }
    }

    private async Task<List<OpsIssue>> FindFailedEmailsAsync(CancellationToken cancellationToken)
    {
        // Bảng không lưu lúc email bị đánh dấu lỗi nên không so theo giờ được; so theo id đã nêu trong các cảnh báo còn lưu.
        // Email lỗi luôn có trước cảnh báo nêu nó, nên cũng bị dọn trước (cùng giữ 32 ngày).
        var payloads = await db.EmailOutbox.Where(x => x.Kind == EmailKind.OpsAlert).Select(x => x.Payload).ToListAsync(cancellationToken);
        var reported = payloads.SelectMany(payload => OpsAlertPayload.Read(payload).Issues).SelectMany(issue => issue.EmailIds ?? []).ToArray();
        var failed = await db.EmailOutbox
            .Where(x => x.Status == EmailStatus.Failed && !reported.Contains(x.Id))
            .Select(x => x.Id)
            .ToListAsync(cancellationToken);
        return failed.Count == 0 ? [] : [new OpsIssue(OpsIssueKind.EmailsFailed, failed.Count, failed)];
    }

    /// <returns>true nếu vừa xếp một email.</returns>
    private async Task<bool> EnqueueAsync(IReadOnlyCollection<OpsIssue> found, CancellationToken cancellationToken)
    {
        if (found.Count == 0)
        {
            return false;
        }

        // API và job có thể kiểm cùng lúc: xem "hôm nay đã báo chưa" và xếp email phải nằm trong cùng một khóa.
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({AlertLockKey})", cancellationToken);
        var today = OpsAlertPolicy.StartOfVietnamDay(time.GetUtcNow());
        var payloads = await db.EmailOutbox
            .Where(x => x.Kind == EmailKind.OpsAlert && x.CreatedAt >= today)
            .Select(x => x.Payload)
            .ToListAsync(cancellationToken);
        var sentToday = payloads.SelectMany(payload => OpsAlertPayload.Read(payload).Issues).Select(issue => issue.Kind).ToHashSet();
        var issues = OpsAlertPolicy.SelectToSend(found, sentToday);
        if (issues.Count == 0)
        {
            return false;
        }

        outbox.Enqueue(new EmailRequest(
            EmailKind.OpsAlert, options.Value.Recipient, UiLanguage.Vi, Payload: OpsAlertPayload.From(issues)));
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        logger.LogWarning("Xếp email cảnh báo vận hành: {Issues}", string.Join(", ", issues.Select(issue => issue.Kind)));
        return true;
    }
}

/// <summary>Nội dung lưu trong hàng đợi; loại vấn đề lưu dạng chữ để đổi thứ tự enum không làm sai dòng cũ.</summary>
public sealed record OpsAlertPayload(IReadOnlyList<OpsAlertPayload.Entry> Entries)
{
    public sealed record Entry(string Kind, long Value, IReadOnlyList<Guid>? EmailIds = null);

    [System.Text.Json.Serialization.JsonIgnore]
    public IEnumerable<OpsIssue> Issues => Entries
        .Where(entry => Enum.IsDefined(typeof(OpsIssueKind), entry.Kind))
        .Select(entry => new OpsIssue(Enum.Parse<OpsIssueKind>(entry.Kind), entry.Value, entry.EmailIds));

    public static OpsAlertPayload From(IEnumerable<OpsIssue> issues) =>
        new([.. issues.Select(issue => new Entry(issue.Kind.ToString(), issue.Value, issue.EmailIds))]);

    public static OpsAlertPayload Read(string? json) =>
        json is null ? new([]) : JsonSerializer.Deserialize<OpsAlertPayload>(json, JsonSerializerOptions.Web)!;
}
