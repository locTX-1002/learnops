using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Ops;

/// <summary>Email chỉ gửi cho người vận hành nên viết thẳng tiếng Việt, không qua file chuỗi song ngữ của người dùng.</summary>
public sealed class OpsAlertEmail : IEmailComposer
{
    public EmailKind Kind => EmailKind.OpsAlert;

    public Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        var lines = OpsAlertPayload.Read(email.Payload).Issues.Select(Describe).ToList();
        return Task.FromResult(new EmailContent(
            $"LearnOps cần kiểm tra: {lines.Count} vấn đề",
            [
                .. lines,
                "Xem log của lần chạy gần nhất ở tab Actions của repo LearnOps. Mỗi ngày có tối đa một email gộp như thế này; job ngừng hoặc sao lưu quá cũ thì báo riêng.",
            ]));
    }

    private static string Describe(OpsIssue issue) => issue.Kind switch
    {
        OpsIssueKind.JobFailing => $"Job nền lỗi {issue.Value} lần liên tiếp. Dữ liệu quá hạn có thể chưa được dọn.",
        OpsIssueKind.BackupFailing => $"Sao lưu lỗi {issue.Value} lần liên tiếp.",
        OpsIssueKind.JobStopped => $"Job nền không chạy {issue.Value} giờ. Kiểm tra workflow theo lịch có bị GitHub tắt không.",
        OpsIssueKind.BackupStale => $"Bản sao lưu gần nhất đã {issue.Value} giờ. Mất dữ liệu lúc này thì không khôi phục được phần mới hơn.",
        OpsIssueKind.DatabaseNearLimit => $"Cơ sở dữ liệu đã dùng {issue.Value}% dung lượng gói free. Đầy thì mọi lệnh ghi sẽ lỗi.",
        OpsIssueKind.DailyEmailsNearLimit => $"Đã gửi {issue.Value}% số email được phép trong ngày (tính theo giờ UTC).",
        OpsIssueKind.MonthlyEmailsNearLimit => $"Đã gửi {issue.Value}% số email được phép trong tháng.",
        OpsIssueKind.EmailsFailed => $"{issue.Value} email gửi lỗi và sẽ không được gửi lại.",
        _ => throw new InvalidOperationException($"Chưa có nội dung cho {issue.Kind}."),
    };
}
