namespace LearnOps.Api.Modules.Accounts;

/// <summary>Token dùng một lần giữa BFF và API; dùng lại thì thu hồi cả phiên (BR-18).</summary>
public sealed class RefreshToken
{
    public Guid Id { get; init; } = Guid.CreateVersion7();

    public required Guid SessionId { get; init; }

    public required byte[] TokenHash { get; init; }

    public Guid? ReplacedById { get; set; }

    public DateTimeOffset? UsedAt { get; set; }

    public required DateTimeOffset ExpiresAt { get; init; }

    public required DateTimeOffset CreatedAt { get; init; }
}
