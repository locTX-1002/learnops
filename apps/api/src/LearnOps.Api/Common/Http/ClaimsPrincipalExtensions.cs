using System.Security.Claims;

namespace LearnOps.Api.Common.Http;

public static class ClaimsPrincipalExtensions
{
    // Giữ ranh giới module (ADR-0001): các module nghiệp vụ dùng chung chỗ đọc claim sub/sid ở Common.
    public static bool TryGetUserId(this ClaimsPrincipal principal, out Guid userId)
    {
        if (Guid.TryParse(principal.FindFirst("sub")?.Value, out var parsed)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out _))
        {
            userId = parsed;
            return true;
        }

        userId = Guid.Empty;
        return false;
    }
}
