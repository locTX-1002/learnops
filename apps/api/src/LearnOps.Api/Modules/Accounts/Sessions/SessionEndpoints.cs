using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;

namespace LearnOps.Api.Modules.Accounts.Sessions;

public sealed record RefreshRequest(string? RefreshToken);

public static class SessionEndpoints
{
    public static void MapSessionEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/refresh", async (
            RefreshRequest request,
            SessionService sessions,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            // Không có IP thì giới hạn theo IP không chạy, nên từ chối như các lệnh đăng nhập khác (BR-40).
            if (http.Connection.RemoteIpAddress is null)
            {
                loggerFactory.CreateLogger(typeof(SessionEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi làm mới phiên");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var result = await sessions.RefreshAsync(request.RefreshToken, http.Connection.RemoteIpAddress, cancellationToken);
            return result.Succeeded
                ? Results.Ok(result.Tokens)
                : ApiProblemWriter.ToResult(ApiError.Unauthenticated, result.FailureReason);
        })
        .Describe(ApiGroup.SignIn, "RefreshSession", "Đổi refresh token lấy cặp token mới; token cũ hết dùng được.")
        .RequireRateLimiting(WriteRateLimit.RefreshIpPolicy);

        endpoints.MapPost("/api/auth/logout", async (
            SessionService sessions,
            HttpContext http,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var sessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            await sessions.LogoutAsync(userId, sessionId, cancellationToken);
            return Results.NoContent();
        })
        .Describe(ApiGroup.SignIn, "Logout", "Thu hồi phiên hiện tại.")
        .RequireAuthorization(SessionAuthentication.LogoutPolicy)
        .WithMetadata(new AllowRevokedSessionMetadata(), new AllowPendingDeletionMetadata());
    }
}
