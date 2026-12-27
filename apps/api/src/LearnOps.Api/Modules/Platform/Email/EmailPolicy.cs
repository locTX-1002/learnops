using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Quy tắc gửi email: BR-29 và ADR-0006.</summary>
public static class EmailPolicy
{
    /// <summary>Resend gói free: 100 email mỗi ngày UTC.</summary>
    public const int DailyLimit = 100;

    /// <summary>Email đăng ký chỉ được dùng 70, để dành 30 cho người đã có tài khoản.</summary>
    public const int DailySignupLimit = 70;

    /// <summary>Resend gói free: 3.000 email mỗi tháng (ADR-0007).</summary>
    public const int MonthlyLimit = 3_000;

    /// <summary>100 email cuối của tháng chỉ dành cho đặt lại mật khẩu và cảnh báo bảo mật (BR-29).</summary>
    public const int MonthlyReserve = 100;

    public static readonly EmailKind[] MonthlyReserveKinds =
        [EmailKind.ResetPassword, EmailKind.NewDevice, EmailKind.TokenReuseAlert];

    public const int MaxAttempts = 3;

    /// <summary>Quá hạn này mà chưa có kết quả thì coi như bên gửi đã chết, bên khác nhận lại.</summary>
    public static readonly TimeSpan ClaimDuration = TimeSpan.FromMinutes(2);

    /// <summary>Phải nhỏ hơn nhiều so với ClaimDuration để không ai nhận lại email đang gửi dở.</summary>
    public static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(30);

    /// <summary>Ghi kết quả sau khi nhà cung cấp đã nhận, kể cả khi API đang dừng.</summary>
    public static readonly TimeSpan ResultWriteTimeout = TimeSpan.FromSeconds(5);

    /// <summary>Độ dài cột email_outbox.last_error.</summary>
    public const int MaxErrorLength = 500;

    public static readonly EmailKind[] SignupKinds = [EmailKind.SignupLink, EmailKind.AlreadyRegistered];

    /// <summary>Email không chứa link hay mã, nên được dời sang ngày sau khi hết hạn mức.</summary>
    public static readonly EmailKind[] DeferrableKinds =
        [EmailKind.NewDevice, EmailKind.TokenReuseAlert, EmailKind.DeletionScheduled, EmailKind.OpsAlert];

    public static short Priority(EmailKind kind) => kind switch
    {
        EmailKind.SignupLink or EmailKind.ResetPassword or EmailKind.AlreadyRegistered => 1,
        EmailKind.NewDevice or EmailKind.TokenReuseAlert or EmailKind.OpsAlert => 2,
        _ => 3,
    };

    public static TimeSpan Lifetime(EmailKind kind) => kind switch
    {
        EmailKind.ResetPassword => TimeSpan.FromMinutes(30),
        EmailKind.SignupLink or EmailKind.AlreadyRegistered => TimeSpan.FromHours(24),
        _ => TimeSpan.FromDays(7),
    };

    public static TimeSpan RetryDelay(int attempts) => TimeSpan.FromMinutes(attempts == 1 ? 1 : 5);
}
