using System.Text;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Common.Logging;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Me;
using LearnOps.Api.Modules.Accounts.PasswordChange;
using LearnOps.Api.Modules.Accounts.PasswordReset;
using LearnOps.Api.Modules.Accounts.Reauthentication;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Ops;
using LearnOps.Api.Modules.Platform.Trash;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;

// Windows mặc định không in được tiếng Việt ra console; Linux đã là UTF-8.
Console.OutputEncoding = Encoding.UTF8;

var builder = WebApplication.CreateBuilder(args);

if (builder.Environment.IsDevelopment())
{
    builder.Configuration.AddEnvFile(builder.Environment.ContentRootPath);
}

builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);
builder.Logging.AddSafeJsonConsole();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddApiErrors();
builder.Services.AddInternalKey(builder.Configuration);
builder.Services.AddWriteRateLimit(builder.Configuration);
builder.Services.AddDatabase(builder.Configuration);
builder.Services.AddAccountsModule(builder.Configuration);
builder.Services.AddPlatformModule(builder.Configuration);
builder.Services.AddNotesModule();
builder.Services.AddErrorLogsModule();
builder.Services.AddRoadmapsModule();
builder.Services.AddAiModule(builder.Configuration);
builder.Services.AddReviewModule();
builder.Services.AddHealthChecks();

var app = builder.Build();

// Thứ tự có chủ ý: ngôn ngữ trước để mọi lỗi dịch được, log bọc ngoài xử lý lỗi để thấy mã cuối cùng.
app.UseRequestLocalization();
app.UseMiddleware<RequestLogMiddleware>();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseMiddleware<InternalKeyMiddleware>();
app.UseMiddleware<OpsCheckMiddleware>();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

// Render gọi /health để biết API đã sẵn sàng (ADR-0006); không cần khóa nội bộ (ADR-0004), không chạm DB.
// Kèm mã commit đang chạy để bước deploy biết bản mới đã lên thật (Render tự đặt RENDER_GIT_COMMIT).
var version = builder.Configuration["RENDER_GIT_COMMIT"] ?? "local";
app.MapHealthChecks(InternalKeyMiddleware.HealthPath, new HealthCheckOptions
{
    ResponseWriter = (context, report) =>
    {
        context.Response.Headers["X-LearnOps-Version"] = version;
        return context.Response.WriteAsync(report.Status.ToString());
    },
});

// Đăng nhập, đăng ký, mật khẩu, tài khoản.
app.MapLoginEndpoints();
app.MapSessionEndpoints();
app.MapReauthenticationEndpoints();
app.MapSignupEndpoints();
app.MapPasswordResetEndpoints();
app.MapPasswordChangeEndpoints();
app.MapMeEndpoints();

// Học tập.
app.MapDashboardEndpoints();
app.MapTodayEndpoints();
app.MapRoadmapEndpoints();
app.MapRoadmapTemplateEndpoints();
app.MapWeekEndpoints();
app.MapItemEndpoints();
app.MapHomeworkEndpoints();
app.MapPlayEndpoints();
app.MapNoteEndpoints();
app.MapErrorLogEndpoints();
app.MapAiEndpoints();
app.MapReviewEndpoints();

// Dùng chung cho mọi loại dữ liệu.
app.MapTrashEndpoints();

app.Run();
