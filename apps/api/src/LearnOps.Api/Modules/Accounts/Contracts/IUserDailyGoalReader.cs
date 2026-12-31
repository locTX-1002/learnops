namespace LearnOps.Api.Modules.Accounts.Contracts;

/// <summary>Đọc mục tiêu học hằng ngày của người dùng để module khác không đọc thẳng bảng users (ADR-0001).</summary>
public interface IUserDailyGoalReader
{
    Task<int?> GetDailyGoalAsync(Guid userId, CancellationToken cancellationToken = default);
}
