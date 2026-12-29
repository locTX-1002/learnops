using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Accounts;

public enum AccountStatus
{
    Active,
    PendingDeletion,
}

public enum UiTheme
{
    System,
    Light,
    Dark,
}

/// <summary>Chỉ tạo sau khi email đã xác minh (BR-39). Không dùng các bảng AspNet* của Identity (ADR-0003).</summary>
public sealed class User
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required string Email { get; set; }

    public required DateTimeOffset EmailVerifiedAt { get; set; }

    public required string DisplayName { get; set; }

    /// <summary>Trống nếu chỉ đăng nhập bằng Google/GitHub.</summary>
    public string? PasswordHash { get; set; }

    public required string SecurityStamp { get; set; }

    public UiLanguage UiLanguage { get; set; }

    public UiTheme UiTheme { get; set; }

    public short DailyGoal { get; set; } = UserPreferences.DefaultDailyGoal;

    public DateTimeOffset? AiConsentAt { get; set; }

    public bool AiEnabled { get; set; } = true;

    public AccountStatus Status { get; set; }

    public DateTimeOffset? DeletionDueAt { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
