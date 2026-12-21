namespace LearnOps.Api.Modules.Accounts;

/// <summary>Đếm số lần sai mật khẩu theo cặp email + IP, kể cả email chưa có tài khoản (FR-01).</summary>
public sealed class LoginLockout
{
    public required string Email { get; init; }

    /// <summary>IPv6 lưu địa chỉ đầu của dải /64 (ADR-0004). Là chuỗi vì EF không nhận IPAddress làm khóa; cột vẫn là inet.</summary>
    public required string Ip { get; init; }

    public int FailedCount { get; set; }

    public DateTimeOffset? LockedUntil { get; set; }

    public required DateTimeOffset UpdatedAt { get; set; }
}
