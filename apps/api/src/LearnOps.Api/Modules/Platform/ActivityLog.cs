using System.Text.Encodings.Web;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform;

/// <summary>Nhật ký hoạt động (FR-13). Before/After là JSON, không chứa nội dung ghi chú.</summary>
public sealed class ActivityLog
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    /// <summary>Không có khóa ngoại: lịch sử lộ trình lọc theo cột này (BR-27).</summary>
    public Guid? RoadmapId { get; init; }

    public required ActivityEntityType EntityType { get; init; }

    public required Guid EntityId { get; init; }

    public required ActivityAction Action { get; init; }

    public string? Before { get; init; }

    public string? After { get; init; }

    public required DateTimeOffset OccurredAt { get; init; }
}

public sealed class ActivityLogWriter(LearnOpsDbContext db, TimeProvider time) : IActivityLog
{
    // Giữ tiếng Việt nguyên văn thay vì mã \uXXXX để dễ đọc và khớp cách EmailOutbox lưu JSON.
    private static readonly JsonSerializerOptions Json =
        new(JsonSerializerDefaults.Web) { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public void Record(ActivityEntry entry)
    {
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = entry.UserId,
            RoadmapId = entry.RoadmapId,
            EntityType = entry.EntityType,
            EntityId = entry.EntityId,
            Action = entry.Action,
            Before = entry.Before is null ? null : JsonSerializer.Serialize(entry.Before, Json),
            After = entry.After is null ? null : JsonSerializer.Serialize(entry.After, Json),
            OccurredAt = entry.OccurredAt ?? time.GetUtcNow(),
        });
    }
}
