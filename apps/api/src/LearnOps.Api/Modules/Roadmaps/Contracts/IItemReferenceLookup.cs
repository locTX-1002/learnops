namespace LearnOps.Api.Modules.Roadmaps.Contracts;

/// <summary>Khóa và tra tên mục học để module khác không đọc thẳng bảng items (ADR-0001).</summary>
public interface IItemReferenceLookup
{
    /// <summary>Khóa chia sẻ dòng mục trong transaction hiện tại nếu mục còn sống và đúng chủ sở hữu.</summary>
    Task<bool> LockSharedIfActiveAsync(Guid userId, Guid itemId, CancellationToken cancellationToken = default);

    /// <summary>Lấy tên các mục còn sống thuộc đúng chủ sở hữu trong một câu SQL.</summary>
    Task<IReadOnlyDictionary<Guid, string>> GetTitlesAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default);

    /// <summary>Lấy lộ trình chứa từng mục còn sống thuộc đúng chủ sở hữu, để ôn thẻ theo khóa (FR-20).</summary>
    Task<IReadOnlyDictionary<Guid, Guid>> GetRoadmapIdsAsync(
        Guid userId, IReadOnlyCollection<Guid> itemIds, CancellationToken cancellationToken = default);
}
