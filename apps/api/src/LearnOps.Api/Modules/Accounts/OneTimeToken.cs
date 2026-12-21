namespace LearnOps.Api.Modules.Accounts;

public enum OneTimeTokenPurpose
{
    ResetPassword,
    SetPassword,
}

/// <summary>Link dùng một lần gửi qua email. Chỉ lưu hash (FR-10).</summary>
public sealed class OneTimeToken
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid UserId { get; init; }

    public required OneTimeTokenPurpose Purpose { get; init; }

    public required byte[] TokenHash { get; init; }

    public required DateTimeOffset ExpiresAt { get; init; }

    public DateTimeOffset? UsedAt { get; set; }

    public required DateTimeOffset CreatedAt { get; init; }
}
