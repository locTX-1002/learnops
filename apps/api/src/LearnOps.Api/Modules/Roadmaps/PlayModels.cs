namespace LearnOps.Api.Modules.Roadmaps;

/// <param name="Key">Mã câu trong màn chơi, ví dụ "ma3".</param>
/// <param name="Misses">Số lần làm sai trước khi đúng; 0 là đúng ngay.</param>
public sealed record PlayResult(string Key, int Misses);

public sealed record PlayResultRequest(string? Key, int? Misses);

public sealed record SavePlayRequest(IReadOnlyList<PlayResultRequest?>? Results, IReadOnlyList<int>? Track);

public sealed record PlayResponse(
    Guid Id, string PlayKey, IReadOnlyList<PlayResult> Results, IReadOnlyList<short>? Track, DateTimeOffset FinishedAt);
