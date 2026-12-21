using System.Globalization;
using System.Threading.RateLimiting;
using LearnOps.Api.Common.Errors;
using Microsoft.Net.Http.Headers;

namespace LearnOps.Api.Common.Http;

/// <summary>
/// Mỗi người dùng tạo/sửa tối đa 60 lần mỗi phút (NFR-02). Bộ đếm nằm trong RAM vì chỉ chạy một bản API (BR-47).
/// Giới hạn theo IP của các API chưa đăng nhập (BR-40) khai báo cùng các API đó.
/// </summary>
public static class WriteRateLimit
{
    private const int PermitsPerMinute = 60;

    public static void AddWriteRateLimit(this IServiceCollection services) => services.AddRateLimiter(options =>
    {
        options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        {
            var userId = context.User.FindFirst("sub")?.Value;
            return userId is null || IsRead(context.Request.Method)
                ? RateLimitPartition.GetNoLimiter("")
                : RateLimitPartition.GetFixedWindowLimiter(userId, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = PermitsPerMinute,
                    Window = TimeSpan.FromMinutes(1),
                });
        });

        options.RejectionStatusCode = ApiError.RateLimited.Status;
        options.OnRejected = (rejected, _) =>
        {
            if (rejected.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
            {
                rejected.HttpContext.Response.Headers[HeaderNames.RetryAfter] =
                    Math.Max(1, (int)Math.Ceiling(wait.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
            }

            return ApiProblemWriter.WriteAsync(rejected.HttpContext, ApiError.RateLimited);
        };
    });

    private static bool IsRead(string method) =>
        HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method);
}
