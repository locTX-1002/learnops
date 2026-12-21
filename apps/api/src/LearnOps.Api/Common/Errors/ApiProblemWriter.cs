using System.Diagnostics;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Common.Errors;

/// <summary>
/// Ghi mọi lỗi theo một mẫu Problem Details (RFC 9457) có thêm code và traceId.
/// Writer mặc định bỏ qua khi client không nhận JSON; writer này luôn ghi vì client duy nhất là BFF.
/// </summary>
public sealed class ApiProblemWriter(IStringLocalizer<ErrorTexts> texts) : IProblemDetailsWriter
{
    private const string CodeKey = "code";

    public bool CanWrite(ProblemDetailsContext context) => true;

    public async ValueTask WriteAsync(ProblemDetailsContext context)
    {
        var problem = context.ProblemDetails;
        var http = context.HttpContext;

        problem.Status ??= http.Response.StatusCode;
        var code = problem.Extensions.TryGetValue(CodeKey, out var value) && value is string given
            ? given
            : ApiError.FromStatus(problem.Status.Value).Code;

        problem.Type = null;
        problem.Title = texts[$"{code}.title"];
        problem.Detail = texts[$"{code}.detail"];
        problem.Extensions[CodeKey] = code;
        problem.Extensions["traceId"] = Activity.Current?.Id ?? http.TraceIdentifier;

        http.Response.StatusCode = problem.Status.Value;
        await http.Response.WriteAsJsonAsync(
            problem, problem.GetType(), options: null, "application/problem+json", http.RequestAborted);
    }

    /// <summary>Trả lỗi từ middleware, nơi không có kết quả của endpoint để trả về.</summary>
    public static ValueTask WriteAsync(HttpContext http, ApiError error)
    {
        http.Response.StatusCode = error.Status;
        return http.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            ProblemDetails = { Status = error.Status, Extensions = { [CodeKey] = error.Code } },
        });
    }
}
