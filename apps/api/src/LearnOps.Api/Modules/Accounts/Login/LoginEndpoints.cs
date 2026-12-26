using System.Net.Mail;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Accounts.Login;

public static class LoginEndpoints
{
    internal const int MaxEmailLength = 254;
    private const int MaxPasswordLength = 128;

    public static void MapLoginEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/auth/login", async (
            LoginRequest request,
            LoginService loginService,
            IStringLocalizer<ErrorTexts> texts,
            HttpContext http,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var clientIp = http.Connection.RemoteIpAddress;
            if (clientIp is null)
            {
                loggerFactory.CreateLogger(typeof(LoginEndpoints))
                    .LogWarning("Thiếu IP người dùng hợp lệ khi đăng nhập");
                return ApiProblemWriter.ToResult(ApiError.InternalError);
            }

            var email = request.Email?.Trim() ?? "";
            var errors = Validate(email, request.Password, texts);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(
                    errors,
                    statusCode: ApiError.ValidationFailed.Status,
                    extensions: new Dictionary<string, object?> { ["code"] = ApiError.ValidationFailed.Code });
            }

            var result = await loginService.LoginAsync(
                email,
                request.Password!,
                request.TurnstileToken,
                request.UserAgent,
                clientIp,
                cancellationToken);

            return result.Failure switch
            {
                LoginFailureKind.None => Results.Ok(result.Response),
                LoginFailureKind.Locked => ApiProblemWriter.ToResult(ApiError.Locked, retryAfterSeconds: result.RetryAfterSeconds),
                LoginFailureKind.TurnstileRequired => ApiProblemWriter.ToResult(ApiError.TurnstileRequired),
                _ => ApiProblemWriter.ToResult(
                    ApiError.InvalidCredentials,
                    turnstileRequired: result.TurnstileRequired ? true : null),
            };
        })
        .Describe(ApiGroup.SignIn, "Login", "Đăng nhập bằng email và mật khẩu.")
        .RequireRateLimiting(WriteRateLimit.LoginIpPolicy);
    }

    private static Dictionary<string, string[]> Validate(
        string trimmedEmail, string? password, IStringLocalizer<ErrorTexts> texts)
    {
        var errors = new Dictionary<string, string[]>();

        if (string.IsNullOrEmpty(trimmedEmail))
        {
            errors["email"] = [texts["login.email_required"]];
        }
        else if (trimmedEmail.Length > MaxEmailLength)
        {
            errors["email"] = [texts["login.email_max_length", MaxEmailLength]];
        }
        else if (!IsValidEmail(trimmedEmail))
        {
            errors["email"] = [texts["login.email_invalid"]];
        }

        if (string.IsNullOrEmpty(password))
        {
            errors["password"] = [texts["login.password_required"]];
        }
        else if (password.Length > MaxPasswordLength)
        {
            errors["password"] = [texts["login.password_max_length", MaxPasswordLength]];
        }

        return errors;
    }

    internal static bool IsValidEmail(string value)
    {
        if (value.Any(char.IsWhiteSpace) || !MailAddress.TryCreate(value, out var address))
        {
            return false;
        }

        return address.Address == value
            && address.Host.Contains('.', StringComparison.Ordinal)
            && !address.Host.StartsWith('.')
            && !address.Host.EndsWith('.')
            && !address.Host.Contains("..", StringComparison.Ordinal);
    }
}
