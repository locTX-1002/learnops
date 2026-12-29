namespace LearnOps.Api.Modules.ErrorLogs.Contracts;

public sealed record OldErrorLogItem(
    Guid Id,
    string Symptom,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>Tìm một lỗi cũ của người học để nhắc xem lại trên thẻ Hôm nay (ADR-0001).</summary>
public interface IOldErrorLogReader
{
    Task<OldErrorLogItem?> FindOldestToRevisitAsync(
        Guid userId,
        DateTimeOffset createdBeforeUtc,
        CancellationToken cancellationToken = default);
}
