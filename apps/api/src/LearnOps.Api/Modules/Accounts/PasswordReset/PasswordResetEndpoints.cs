using System.Globalization;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Signup;
using Microsoft.Extensions.Localization;
using Microsoft.Net.Http.Headers;

namespace LearnOps.Api.Modules.Accounts.PasswordReset;

public static class PasswordResetEndpoints
{
    public static void MapPasswordResetEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/password-reset", async (
            PasswordResetApiRequest request,
            PasswordResetService resetService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(PasswordResetEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi yêu cầu đặt lại mật khẩu");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var email = request.Email?.Trim() ?? "";
            var errors = ValidateEmail(email, texts);
            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await resetService.RequestResetAsync(
                email,
                request.TurnstileToken,
                clientIp,
                cancellationToken);

            switch (result.Failure)
            {
                case PasswordResetRequestFailureKind.None:
                    return Results.Accepted();
                case PasswordResetRequestFailureKind.TurnstileRequired:
                    return ApiProblemWriter.ToResult(ApiError.TurnstileRequired);
                default:
                    http.Response.Headers[HeaderNames.RetryAfter] =
                        result.RetryAfterSeconds!.Value.ToString(CultureInfo.InvariantCulture);
                    return ApiProblemWriter.ToResult(ApiError.EmailQuotaExhausted, retryAfterSeconds: result.RetryAfterSeconds);
            }
        })
        .Describe(ApiGroup.Password, "RequestPasswordReset", "Gửi link đặt lại khi quên mật khẩu.")
        .RequireRateLimiting(WriteRateLimit.PasswordResetIpPolicy);

        endpoints.MapGet("/api/auth/password-reset/links/{token}", async (
            string token,
            PasswordResetService resetService,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            // Không gửi Referer khi mở link đặt lại mật khẩu (tương tự kiểm link đăng ký).
            http.Response.Headers["Referrer-Policy"] = "no-referrer";

            if (http.Connection.RemoteIpAddress is null)
            {
                loggerFactory.CreateLogger(typeof(PasswordResetEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi kiểm link đặt lại mật khẩu");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var result = await resetService.CheckLinkAsync(token.Trim(), cancellationToken);
            return result.Failure switch
            {
                PasswordResetLinkCheckFailureKind.None => Results.Ok(result.Response),
                _ => ApiProblemWriter.ToResult(ApiError.LinkExpired),
            };
        })
        .Describe(ApiGroup.Password, "CheckPasswordResetLink", "Kiểm link đặt lại còn hạn, không dùng mất link.")
        .RequireRateLimiting(WriteRateLimit.LinkIpPolicy);

        endpoints.MapPost("/api/auth/password-reset/complete", async (
            CompletePasswordResetRequest request,
            PasswordResetService resetService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(PasswordResetEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi đặt lại mật khẩu");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var token = request.Token?.Trim() ?? "";
            var errors = ValidateComplete(token, request.Password, texts);
            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await resetService.CompleteAsync(
                token,
                request.Password!,
                request.UserAgent,
                clientIp,
                cancellationToken);

            return result.Failure switch
            {
                CompletePasswordResetFailureKind.None => Results.Ok(result.Response),
                CompletePasswordResetFailureKind.PasswordPwned => ApiProblemWriter.ToResult(ApiError.PasswordPwned),
                _ => ApiProblemWriter.ToResult(ApiError.LinkExpired),
            };
        })
        .Describe(ApiGroup.Password, "CompletePasswordReset", "Đặt mật khẩu mới bằng link, thu hồi mọi phiên cũ.")
        .RequireRateLimiting(WriteRateLimit.LinkIpPolicy);
    }

    private static Dictionary<string, string[]> ValidateEmail(string trimmedEmail, IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrEmpty(trimmedEmail))
        {
            errors["email"] = [texts["login.email_required"]];
        }
        else if (trimmedEmail.Length > LoginEndpoints.MaxEmailLength)
        {
            errors["email"] = [texts["login.email_max_length", LoginEndpoints.MaxEmailLength]];
        }
        else if (!LoginEndpoints.IsValidEmail(trimmedEmail))
        {
            errors["email"] = [texts["login.email_invalid"]];
        }

        return errors;
    }

    private static Dictionary<string, string[]> ValidateComplete(
        string trimmedToken, string? password, IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrEmpty(trimmedToken))
        {
            errors["token"] = [texts["password_reset.token_required"]];
        }

        if (password is null || password.Length < SignupPolicy.MinPasswordLength || password.Length > SignupPolicy.MaxPasswordLength)
        {
            errors["password"] = [texts["signup.password_length"]];
        }

        return errors;
    }
}
