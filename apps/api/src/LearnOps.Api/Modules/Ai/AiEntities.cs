namespace LearnOps.Api.Modules.Ai;

/// <summary>Một bộ câu hỏi ôn tập sinh từ ghi chú bằng AI (FR-08).</summary>
public sealed class AiQuestionSet
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required Guid NoteId { get; init; }

    public required int NoteRowVersion { get; init; }

    public required string Provider { get; init; }

    public required string Model { get; set; }

    public required string PromptVersion { get; init; }

    public required string Language { get; init; }

    public string Status { get; set; } = "pending";

    public int? InputTokens { get; set; }

    public int? OutputTokens { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public DateTimeOffset? CompletedAt { get; set; }
}

/// <summary>Một câu hỏi kèm đáp án và trích dẫn căn cứ trong bộ câu hỏi AI.</summary>
public sealed class AiQuestion
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid QuestionSetId { get; init; }

    public required int Position { get; init; }

    public required string Question { get; init; }

    public required string Answer { get; init; }

    public required string Citation { get; init; }
}

/// <summary>Tổng số token (vào + ra) người dùng đã tiêu thụ trong ngày giờ Việt Nam UTC+7 (BR-11, BR-12).</summary>
public sealed class AiUsageDaily
{
    public required Guid UserId { get; init; }

    public required DateOnly UsageDate { get; init; }

    public int TokensUsed { get; set; }
}

/// <summary>Cờ trạng thái toàn hệ thống, ví dụ ai_paused_until khi nhà cung cấp AI trả 429 (FR-08).</summary>
public sealed class SystemFlag
{
    public required string Key { get; init; }

    public required string Value { get; set; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
