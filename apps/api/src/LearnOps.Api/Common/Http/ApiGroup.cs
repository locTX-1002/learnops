namespace LearnOps.Api.Common.Http;

/// <summary>
/// Các nhóm API theo chức năng. Mỗi nhóm là một đề mục cùng tên trong docs/api/README.md, và ApiCatalogTests giữ hai bên khớp nhau.
/// </summary>
public static class ApiGroup
{
    public const string SignIn = "Đăng nhập và phiên";
    public const string Signup = "Đăng ký";
    public const string Password = "Mật khẩu";
    public const string Account = "Tài khoản của tôi";
    public const string Dashboard = "Tổng quan";
    public const string Roadmaps = "Lộ trình";
    public const string Weeks = "Tuần";
    public const string Items = "Mục học";
    public const string Homeworks = "Bài tập về nhà";
    public const string Notes = "Ghi chú";
    public const string ErrorLogs = "Nhật ký lỗi";
    public const string Trash = "Thùng rác";
    public const string Ai = "Trợ lý AI";
    public const string Review = "Ôn thẻ";

    /// <summary>Khai báo nhóm, tên và chú thích của một API. Tên là động từ + đối tượng, không trùng trong toàn hệ thống.</summary>
    public static RouteHandlerBuilder Describe(
        this RouteHandlerBuilder endpoint,
        string group,
        string name,
        string summary) =>
        endpoint.WithTags(group).WithName(name).WithSummary(summary);
}
