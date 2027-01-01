using LearnOps.Api.Common;

namespace LearnOps.Api.Modules.Accounts.Contracts;

public sealed record UserAiSettings(DateTimeOffset? ConsentAt, bool Enabled);

/// <summary>Đọc và đổi lựa chọn AI của người dùng để module AI không chạm thẳng bảng users (ADR-0001).</summary>
public interface IUserAiSettings
{
    Task<UserAiSettings?> GetAsync(Guid userId, CancellationToken cancellationToken = default);

    /// <summary>Chỉ ghi phần được yêu cầu; trả false khi không còn người dùng.</summary>
    Task<bool> UpdateAsync(
        Guid userId, bool acceptConsent, bool? enabled, DateTimeOffset now, CancellationToken cancellationToken = default);
}

/// <summary>Ngôn ngữ giao diện của người dùng, để module khác soạn nội dung đúng tiếng (FR-11).</summary>
public interface IUserLanguageReader
{
    Task<UiLanguage?> GetUiLanguageAsync(Guid userId, CancellationToken cancellationToken = default);
}
