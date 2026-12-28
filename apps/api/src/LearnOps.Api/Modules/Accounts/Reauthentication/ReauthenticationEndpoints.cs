using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.Reauthentication;

public static class ReauthenticationEndpoints
{
    public static void MapReauthenticationEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/reauthenticate", async (
            ReauthenticateRequest request,
            ReauthenticationService service,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            if (!SessionAuthentication.TryGetIds(http.User, out var userId, out var sessionId))
            {
                return ApiProblemWriter.ToResult(ApiError.Unauthenticated);
            }

            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(ReauthenticationEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi xác thực lại");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var errors = Validate(request.Password, texts);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var result = await service.ReauthenticateAsync(userId, sessionId, request.Password!, clientIp, cancellationToken);
            return result.Failure switch
            {
                ReauthenticateFailureKind.None => Results.NoContent(),
                ReauthenticateFailureKind.Locked => ApiProblemWriter.ToResult(ApiError.Locked, retryAfterSeconds: result.RetryAfterSeconds),
                ReauthenticateFailureKind.InvalidCredentials => ApiProblemWriter.ToResult(ApiError.InvalidCredentials),
                _ => ApiProblemWriter.ToResult(ApiError.Unauthenticated),
            };
        })
        .Describe(ApiGroup.SignIn, "Reauthenticate", "Nhập lại mật khẩu trước thao tác nhạy cảm.")
        .RequireAuthorization()
        .WithMetadata(new AllowPendingDeletionMetadata());
    }

    private static Dictionary<string, string[]> Validate(string? password, IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrEmpty(password))
        {
            errors["password"] = [texts["login.password_required"]];
        }
        else if (password.Length > SignupPolicy.MaxPasswordLength)
        {
            errors["password"] = [texts["login.password_max_length", SignupPolicy.MaxPasswordLength]];
        }

        return errors;
    }
}
