using LearnOps.Api.Common;
using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Me;

/// <summary>Đọc thông tin tài khoản hiện tại và cập nhật từng phần cài đặt giao diện bằng một câu UPDATE.</summary>
public sealed class MeService(LearnOpsDbContext db, TimeProvider time)
{
    public async Task<MeResponse?> GetAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new
            {
                u.Id,
                u.Email,
                u.UiLanguage,
                u.UiTheme,
                u.CreatedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        return user is null
            ? null
            : new MeResponse(
                user.Id,
                user.Email,
                MePreferenceValues.FormatLanguage(user.UiLanguage),
                MePreferenceValues.FormatTheme(user.UiTheme),
                user.CreatedAt);
    }

    public async Task<bool> UpdatePreferencesAsync(
        Guid userId,
        UiLanguage? uiLanguage,
        UiTheme? uiTheme,
        CancellationToken cancellationToken = default)
    {
        if (uiLanguage is null && uiTheme is null)
        {
            throw new ArgumentException("Cần truyền ít nhất một trong uiLanguage hoặc uiTheme.");
        }

        var now = time.GetUtcNow();

        // Chỉ đưa cột được gửi vào mệnh đề SET để hai request đồng thời đổi hai trường khác nhau không ghi đè nhau.
        var updated = await db.Users
            .Where(u => u.Id == userId)
            .ExecuteUpdateAsync(
                setters =>
                {
                    if (uiLanguage is { } language)
                    {
                        setters.SetProperty(u => u.UiLanguage, language);
                    }

                    if (uiTheme is { } theme)
                    {
                        setters.SetProperty(u => u.UiTheme, theme);
                    }

                    setters.SetProperty(u => u.UpdatedAt, now);
                },
                cancellationToken);

        return updated > 0;
    }
}
