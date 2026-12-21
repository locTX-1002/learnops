using System.Diagnostics;
using Microsoft.AspNetCore.Diagnostics;

namespace LearnOps.Api.Common.Http;

/// <summary>
/// Mỗi request một dòng log. Ghi mẫu đường dẫn (/links/{token}) thay vì đường dẫn thật,
/// vì link kiểm email có token nằm trên đường dẫn (STRIDE I5).
/// </summary>
public sealed class RequestLogMiddleware(RequestDelegate next, ILogger<RequestLogMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        if (context.Request.Path.Equals(InternalKeyMiddleware.HealthPath, StringComparison.OrdinalIgnoreCase))
        {
            await next(context);
            return;
        }

        var started = Stopwatch.GetTimestamp();
        await next(context);

        // Sau khi có lỗi, framework gỡ endpoint khỏi request nhưng vẫn giữ ở feature này.
        var endpoint = context.GetEndpoint() ?? context.Features.Get<IExceptionHandlerFeature>()?.Endpoint;
        logger.LogInformation(
            "{Method} {Route} trả {Status} sau {ElapsedMs} ms",
            KnownMethod(context.Request.Method),
            (endpoint as RouteEndpoint)?.RoutePattern.RawText ?? "(không khớp API nào)",
            context.Response.StatusCode,
            (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
    }

    // Tên method do bên gọi tự đặt được, nên chỉ ghi các tên chuẩn.
    private static string KnownMethod(string method) =>
        HttpMethods.IsGet(method) || HttpMethods.IsPost(method) || HttpMethods.IsPut(method)
        || HttpMethods.IsPatch(method) || HttpMethods.IsDelete(method) ? method : "(khác)";
}
