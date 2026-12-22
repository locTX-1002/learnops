using System.Globalization;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Modules.Accounts.Login;
using Microsoft.Extensions.Localization;
using Microsoft.Net.Http.Headers;

namespace LearnOps.Api.Modules.Accounts.Signup;

public static class SignupEndpoints
{
    public static void MapSignupEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/signup", async (
            SignupApiRequest request,
            SignupService signupService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(SignupEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi đăng ký");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var email = request.Email?.Trim() ?? "";
            var errors = Validate(email, request.Language, texts, out var language);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var result = await signupService.RequestSignupAsync(
                email,
                language,
                request.TurnstileToken,
                clientIp,
                cancellationToken);

            switch (result.Failure)
            {
                case SignupFailureKind.None:
                    return Results.Accepted(value: result.Response);
                case SignupFailureKind.TurnstileRequired:
                    return ApiProblemWriter.ToResult(ApiError.TurnstileRequired);
                case SignupFailureKind.SignupClosed:
                    return ApiProblemWriter.ToResult(ApiError.SignupClosed);
                default:
                    http.Response.Headers[HeaderNames.RetryAfter] =
                        result.RetryAfterSeconds!.Value.ToString(CultureInfo.InvariantCulture);
                    return ApiProblemWriter.ToResult(ApiError.EmailQuotaExhausted, retryAfterSeconds: result.RetryAfterSeconds);
            }
        })
        .RequireRateLimiting(WriteRateLimit.SignupIpPolicy);
    }

    private static Dictionary<string, string[]> Validate(
        string trimmedEmail,
        string? rawLanguage,
        IStringLocalizer<ErrorTexts> texts,
        out UiLanguage language)
    {
        var errors = new Dictionary<string, string[]>();
        language = UiLanguage.Vi;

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

        if (string.IsNullOrEmpty(rawLanguage))
        {
            language = UiLanguage.Vi;
        }
        else if (string.Equals(rawLanguage, "vi", StringComparison.Ordinal))
        {
            language = UiLanguage.Vi;
        }
        else if (string.Equals(rawLanguage, "en", StringComparison.Ordinal))
        {
            language = UiLanguage.En;
        }
        else
        {
            errors["language"] = [texts["signup.language_invalid"]];
        }

        return errors;
    }
}
