namespace LearnOps.Api.Tests;

/// <summary>Cấu hình đủ để job khởi động trong test; không máy chủ mail nào được gọi tới.</summary>
internal static class JobSettings
{
    public static Dictionary<string, string?> For(string connectionString) => new()
    {
        ["ConnectionStrings:Job"] = connectionString,
        ["EMAIL_PROVIDER"] = "smtp",
        ["EMAIL_FROM"] = "LearnOps <no-reply@learnops.test>",
        ["OPS_ALERT_EMAIL"] = "van-hanh@learnops.test",
        ["SMTP_HOST"] = "localhost",
        ["SMTP_PORT"] = "1",
        ["SMTP_SECURITY"] = "none",
        ["EMAIL_CONTENT_KEY"] = Convert.ToBase64String(new byte[32]),
    };
}
