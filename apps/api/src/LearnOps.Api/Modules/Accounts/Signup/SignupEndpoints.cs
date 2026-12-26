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
            var errors = ValidateSignup(email, request.Language, texts, out var language);
            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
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
        .Describe(ApiGroup.Signup, "RequestSignup", "Gửi link và mã đăng ký tới email, kể cả gửi lại.")
        .RequireRateLimiting(WriteRateLimit.SignupIpPolicy);

        endpoints.MapGet("/api/auth/signup/links/{token}", async (
            string token,
            SignupCompleteService completeService,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            // Không gửi Referer khi mở link đăng ký (TC-130).
            http.Response.Headers["Referrer-Policy"] = "no-referrer";

            if (http.Connection.RemoteIpAddress is null)
            {
                loggerFactory.CreateLogger(typeof(SignupEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi kiểm link đăng ký");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var result = await completeService.CheckLinkAsync(token, cancellationToken);
            return result.Failure switch
            {
                SignupLinkCheckFailureKind.None => Results.Ok(result.Response),
                SignupLinkCheckFailureKind.AlreadyRegistered => ApiProblemWriter.ToResult(ApiError.AlreadyRegistered),
                _ => ApiProblemWriter.ToResult(ApiError.LinkExpired),
            };
        })
        .Describe(ApiGroup.Signup, "CheckSignupLink", "Kiểm link đăng ký còn hạn, không dùng mất link.")
        .RequireRateLimiting(WriteRateLimit.LinkIpPolicy);

        endpoints.MapPost("/api/auth/signup/verify-code", async (
            VerifyCodeRequest request,
            SignupCompleteService completeService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            if (http.Connection.RemoteIpAddress is null)
            {
                loggerFactory.CreateLogger(typeof(SignupEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi nhập mã đăng ký");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var email = request.Email?.Trim() ?? "";
            var errors = ValidateVerifyCode(email, request.Code, texts);
            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await completeService.VerifyCodeAsync(email, request.Code!, cancellationToken);
            return result.Failure switch
            {
                VerifyCodeFailureKind.None => Results.Ok(result.Response),
                VerifyCodeFailureKind.InvalidCode => ApiProblemWriter.ToResult(ApiError.InvalidCode, attemptsLeft: result.AttemptsLeft),
                VerifyCodeFailureKind.Locked => ApiProblemWriter.ToResult(ApiError.Locked, retryAfterSeconds: result.RetryAfterSeconds),
                _ => ApiProblemWriter.ToResult(ApiError.LinkExpired),
            };
        })
        .Describe(ApiGroup.Signup, "VerifySignupCode", "Kiểm mã 6 số, trả vé đặt mật khẩu.")
        .RequireRateLimiting(WriteRateLimit.LinkIpPolicy);

        endpoints.MapPost("/api/auth/signup/complete", async (
            CompleteSignupRequest request,
            SignupCompleteService completeService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(SignupEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi hoàn tất đăng ký");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var linkToken = string.IsNullOrWhiteSpace(request.LinkToken) ? null : request.LinkToken;
            var completionToken = string.IsNullOrWhiteSpace(request.CompletionToken) ? null : request.CompletionToken;
            var displayName = UserPreferences.NormalizeDisplayName(request.DisplayName);
            var errors = ValidateComplete(linkToken, completionToken, displayName, request.Password, texts);
            if (errors.Count > 0)
            {
                return ApiProblemWriter.ToValidationResult(errors);
            }

            var result = await completeService.CompleteAsync(
                linkToken,
                completionToken,
                displayName,
                request.Password!,
                request.UserAgent,
                clientIp,
                cancellationToken);

            return result.Failure switch
            {
                CompleteSignupFailureKind.None => Results.Created("/api/me", result.Response),
                CompleteSignupFailureKind.PasswordPwned => ApiProblemWriter.ToResult(ApiError.PasswordPwned),
                CompleteSignupFailureKind.AlreadyRegistered => ApiProblemWriter.ToResult(ApiError.AlreadyRegistered),
                CompleteSignupFailureKind.SignupClosed => ApiProblemWriter.ToResult(ApiError.SignupClosed),
                _ => ApiProblemWriter.ToResult(ApiError.LinkExpired),
            };
        })
        .Describe(ApiGroup.Signup, "CompleteSignup", "Đặt tên và mật khẩu, tạo tài khoản rồi đăng nhập.")
        .RequireRateLimiting(WriteRateLimit.LinkIpPolicy);
    }

    private static void ValidateEmail(string trimmedEmail, IStringLocalizer<ErrorTexts> texts, Dictionary<string, string[]> errors)
    {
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
    }

    private static Dictionary<string, string[]> ValidateSignup(
        string trimmedEmail,
        string? rawLanguage,
        IStringLocalizer<ErrorTexts> texts,
        out UiLanguage language)
    {
        var errors = new Dictionary<string, string[]>();
        language = UiLanguage.Vi;

        ValidateEmail(trimmedEmail, texts, errors);

        if (string.IsNullOrEmpty(rawLanguage))
        {
            language = UiLanguage.Vi;
        }
        else if (UserPreferences.TryParseLanguage(rawLanguage, out var parsedLanguage))
        {
            language = parsedLanguage;
        }
        else
        {
            errors["language"] = [texts["signup.language_invalid"]];
        }

        return errors;
    }

    private static Dictionary<string, string[]> ValidateVerifyCode(
        string trimmedEmail,
        string? code,
        IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();
        ValidateEmail(trimmedEmail, texts, errors);

        if (!SignupCrypto.IsValidSixAsciiDigits(code))
        {
            errors["code"] = [texts["signup.code_invalid"]];
        }

        return errors;
    }

    private static Dictionary<string, string[]> ValidateComplete(
        string? linkToken,
        string? completionToken,
        string displayName,
        string? password,
        IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();

        if ((linkToken is null) == (completionToken is null))
        {
            errors["linkToken"] = [texts["signup.token_choice_invalid"]];
        }

        if (!UserPreferences.IsValidDisplayName(displayName))
        {
            errors["displayName"] = [texts["accounts.display_name_length", UserPreferences.MaxDisplayNameLength]];
        }

        if (password is null || password.Length < SignupPolicy.MinPasswordLength || password.Length > SignupPolicy.MaxPasswordLength)
        {
            errors["password"] = [texts["signup.password_length"]];
        }

        return errors;
    }
}
