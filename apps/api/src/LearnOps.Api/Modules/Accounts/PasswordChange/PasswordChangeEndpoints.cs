using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.PasswordChange;

public static class PasswordChangeEndpoints
{
    public static void MapPasswordChangeEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/password/change", async (
            PasswordChangeRequest request,
            PasswordChangeService service,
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
                loggerFactory.CreateLogger(typeof(PasswordChangeEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi đổi mật khẩu");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var result = await service.ChangeAsync(
                userId,
                sessionId,
                request.CurrentPassword,
                request.NewPassword,
                clientIp,
                cancellationToken);

            return result.Failure switch
            {
                PasswordChangeFailureKind.None => Results.NoContent(),
                PasswordChangeFailureKind.ReauthRequired => ApiProblemWriter.ToResult(ApiError.ReauthRequired),
                PasswordChangeFailureKind.ValidationFailed => ApiProblemWriter.ToValidationResult(BuildValidationErrors(result.Validation!, texts)),
                PasswordChangeFailureKind.Locked => ApiProblemWriter.ToResult(ApiError.Locked, retryAfterSeconds: result.RetryAfterSeconds),
                PasswordChangeFailureKind.CurrentPasswordIncorrect => ApiProblemWriter.ToValidationResult(new Dictionary<string, string[]>
                {
                    ["currentPassword"] = [texts["password_change.current_password_incorrect"]],
                }),
                PasswordChangeFailureKind.PasswordPwned => ApiProblemWriter.ToResult(ApiError.PasswordPwned),
                _ => ApiProblemWriter.ToResult(ApiError.Unauthenticated),
            };
        })
        .Describe(ApiGroup.Password, "ChangePassword", "Đổi mật khẩu khi đang đăng nhập và còn nhớ mật khẩu cũ.")
        .RequireAuthorization()
        .WithMetadata(new AllowPendingDeletionMetadata());
    }

    private static Dictionary<string, string[]> BuildValidationErrors(
        PasswordChangeValidation validation, IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();
        if (validation.CurrentPasswordRequired)
        {
            errors["currentPassword"] = [texts["password_change.current_password_required"]];
        }
        else if (validation.CurrentPasswordTooLong)
        {
            errors["currentPassword"] = [texts["login.password_max_length", SignupPolicy.MaxPasswordLength]];
        }

        if (validation.NewPasswordInvalidLength)
        {
            errors["newPassword"] = [texts["signup.password_length"]];
        }

        return errors;
    }
}
