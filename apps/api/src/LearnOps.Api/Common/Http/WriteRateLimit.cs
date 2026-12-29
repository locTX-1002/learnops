using System.Globalization;
using System.Threading.RateLimiting;
using LearnOps.Api.Common.Errors;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using Microsoft.Net.Http.Headers;

namespace LearnOps.Api.Common.Http;

/// <summary>
/// Mỗi người dùng tạo/sửa tối đa 60 lần mỗi phút (NFR-02). Bộ đếm nằm trong RAM vì chỉ chạy một bản API (BR-47).
/// Chính sách theo IP: login-ip 20 lần/phút, signup-ip 5 lần/giờ, link-ip 30 lần/phút, refresh-ip 60 lần/phút, password-reset-ip 10 lần/phút (gộp IPv6 /64, BR-40, ADR-0004).
/// </summary>
public static class WriteRateLimit
{
    public const string LoginIpPolicy = "login-ip";
    public const string SignupIpPolicy = "signup-ip";
    public const string LinkIpPolicy = "link-ip";
    public const string RefreshIpPolicy = "refresh-ip";
    public const string PasswordResetIpPolicy = "password-reset-ip";

    private const int PermitsPerMinute = 60;
    private const int LoginPermitsPerMinute = 20;
    private const int SignupPermitsPerHour = 5;
    private const int LinkPermitsPerMinute = 30;
    private const int RefreshPermitsPerMinute = 60;
    private const int PasswordResetPermitsPerMinute = 10;

    public static void AddWriteRateLimit(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<WriteRateLimitOptions>()
            .Configure(options =>
            {
                options.RawWindow = configuration[WriteRateLimitOptions.WindowName];
                if (TimeSpan.TryParse(options.RawWindow?.Trim(), CultureInfo.InvariantCulture, out var parsed)
                    && parsed > TimeSpan.Zero
                    && parsed <= WriteRateLimitOptions.MaxWindow)
                {
                    options.Window = parsed;
                }
            })
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<WriteRateLimitOptions>, WriteRateLimitOptionsValidator>();

        services.AddRateLimiter(_ => { });
        services.AddOptions<RateLimiterOptions>()
            .Configure<IOptions<WriteRateLimitOptions>>((options, writeLimitOptions) =>
            {
                var writeWindow = writeLimitOptions.Value.Window;

                options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                {
                    var userId = context.User.FindFirst("sub")?.Value;
                    return userId is null || IsRead(context.Request.Method)
                        ? RateLimitPartition.GetNoLimiter("")
                        : RateLimitPartition.GetFixedWindowLimiter(userId, _ => new FixedWindowRateLimiterOptions
                        {
                            PermitLimit = PermitsPerMinute,
                            Window = writeWindow,
                        });
                });

                options.AddPolicy(LoginIpPolicy, context =>
                {
                    var ip = context.Connection.RemoteIpAddress;
                    // Thiếu IP để endpoint trả 500 internal_error và ghi log cảnh báo, không gộp chung mọi request vào một khóa giả.
                    if (ip is null)
                    {
                        return RateLimitPartition.GetNoLimiter("login-missing-ip");
                    }

                    var partitionKey = $"login:{ClientIp.ToLimitKey(ip)}";
                    return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = LoginPermitsPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                    });
                });

                options.AddPolicy(SignupIpPolicy, context =>
                {
                    var ip = context.Connection.RemoteIpAddress;
                    // Thiếu IP để endpoint trả 500 internal_error và ghi log cảnh báo, không gộp chung mọi request vào một khóa giả.
                    if (ip is null)
                    {
                        return RateLimitPartition.GetNoLimiter("signup-missing-ip");
                    }

                    var partitionKey = $"signup:{ClientIp.ToLimitKey(ip)}";
                    return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = SignupPermitsPerHour,
                        Window = TimeSpan.FromHours(1),
                    });
                });

                options.AddPolicy(LinkIpPolicy, context =>
                {
                    var ip = context.Connection.RemoteIpAddress;
                    // Thiếu IP để endpoint trả 500 internal_error và ghi log cảnh báo, không gộp chung mọi request vào một khóa giả.
                    if (ip is null)
                    {
                        return RateLimitPartition.GetNoLimiter("link-missing-ip");
                    }

                    var partitionKey = $"link:{ClientIp.ToLimitKey(ip)}";
                    return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = LinkPermitsPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                    });
                });

                options.AddPolicy(RefreshIpPolicy, context =>
                {
                    var ip = context.Connection.RemoteIpAddress;
                    if (ip is null)
                    {
                        return RateLimitPartition.GetNoLimiter("refresh-missing-ip");
                    }

                    var partitionKey = $"refresh:{ClientIp.ToLimitKey(ip)}";
                    return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = RefreshPermitsPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                    });
                });

                options.AddPolicy(PasswordResetIpPolicy, context =>
                {
                    var ip = context.Connection.RemoteIpAddress;
                    if (ip is null)
                    {
                        return RateLimitPartition.GetNoLimiter("password-reset-missing-ip");
                    }

                    var partitionKey = $"password-reset:{ClientIp.ToLimitKey(ip)}";
                    return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = PasswordResetPermitsPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                    });
                });

                options.RejectionStatusCode = ApiError.RateLimited.Status;
                options.OnRejected = (rejected, _) =>
                {
                    int? retryAfterSeconds = null;
                    if (rejected.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
                    {
                        retryAfterSeconds = Math.Max(1, (int)Math.Ceiling(wait.TotalSeconds));
                        rejected.HttpContext.Response.Headers[HeaderNames.RetryAfter] =
                            retryAfterSeconds.Value.ToString(CultureInfo.InvariantCulture);
                    }

                    return ApiProblemWriter.WriteAsync(rejected.HttpContext, ApiError.RateLimited, retryAfterSeconds: retryAfterSeconds);
                };
            });
    }

    private static bool IsRead(string method) =>
        HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method);

    private sealed class WriteRateLimitOptionsValidator : IValidateOptions<WriteRateLimitOptions>
    {
        public ValidateOptionsResult Validate(string? name, WriteRateLimitOptions options) =>
            options.FindError() is { } error
                ? ValidateOptionsResult.Fail(error)
                : ValidateOptionsResult.Success;
    }
}
