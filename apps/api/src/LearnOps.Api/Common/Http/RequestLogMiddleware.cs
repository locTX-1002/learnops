using System.Diagnostics;
using LearnOps.Api.Common.Logging;
using Microsoft.AspNetCore.Diagnostics;

namespace LearnOps.Api.Common.Http;

/// <summary>
/// Mỗi request một dòng log. Che token trên đường dẫn link đăng ký/đặt lại mật khẩu thành /***
/// và dùng mẫu route để token trong URL không bao giờ lọt vào log (STRIDE I5, TC-161).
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
        var rawRoute = (endpoint as RouteEndpoint)?.RoutePattern.RawText;
        var route = rawRoute is null ? "(không khớp API nào)" : TokenPathMask.Mask(rawRoute);
        logger.LogInformation(
            "{Method} {Route} trả {Status} sau {ElapsedMs} ms",
            KnownMethod(context.Request.Method),
            route,
            context.Response.StatusCode,
            (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
    }

    // Tên method do bên gọi tự đặt được, nên chỉ ghi các tên chuẩn.
    private static string KnownMethod(string method) =>
        HttpMethods.IsGet(method) || HttpMethods.IsPost(method) || HttpMethods.IsPut(method)
        || HttpMethods.IsPatch(method) || HttpMethods.IsDelete(method) ? method : "(khác)";
}
