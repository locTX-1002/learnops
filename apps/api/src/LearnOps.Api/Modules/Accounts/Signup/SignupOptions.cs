using System.Globalization;

namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>Cấu hình đăng ký: khóa HMAC mã 6 số, URL công khai của BFF và trần số tài khoản (BR-37, BR-45).</summary>
public sealed class SignupOptions
{
    public const string CodeHmacKeyName = "Auth:CodeHmacKey";
    public const string CodeHmacKeyEnvName = "Auth__CodeHmacKey";
    public const string PublicUrlName = "App:PublicUrl";
    public const string PublicUrlEnvName = "App__PublicUrl";
    public const string MaxAccountsName = "Signup:MaxAccounts";
    public const string MaxAccountsEnvName = "Signup__MaxAccounts";

    public string? CodeHmacKey { get; set; }

    public string? PublicUrl { get; set; }

    public string? RawMaxAccounts { get; set; }

    public int MaxAccounts { get; set; } = SignupPolicy.DefaultMaxAccounts;

    public string NormalizedPublicUrl => (PublicUrl ?? "").Trim().TrimEnd('/');

    /// <summary>Giải mã khóa HMAC 32+ byte; chỉ gọi sau khi validator đã chạy lúc khởi động.</summary>
    public byte[] GetCodeHmacKeyBytes()
    {
        var bytes = Convert.FromBase64String((CodeHmacKey ?? "").Trim());
        if (bytes.Length < SignupPolicy.MinHmacKeyBytes)
        {
            throw new InvalidOperationException($"Biến môi trường {CodeHmacKeyEnvName} phải tối thiểu {SignupPolicy.MinHmacKeyBytes} byte.");
        }

        return bytes;
    }

    /// <summary>Trả thông báo lỗi đầu tiên (không bao giờ chép giá trị khóa bí mật) hoặc null nếu hợp lệ.</summary>
    public string? FindError(bool isDevelopment)
    {
        if (string.IsNullOrWhiteSpace(CodeHmacKey))
        {
            return $"Thiếu biến môi trường {CodeHmacKeyEnvName} (khóa HMAC base64 >= 32 byte; xem .env.example).";
        }

        if (!TryDecodeHmacKey(CodeHmacKey, out var keyLength))
        {
            return $"Biến môi trường {CodeHmacKeyEnvName} phải là chuỗi base64 hợp lệ.";
        }

        if (keyLength < SignupPolicy.MinHmacKeyBytes)
        {
            return $"Biến môi trường {CodeHmacKeyEnvName} phải giải mã ra tối thiểu {SignupPolicy.MinHmacKeyBytes} byte.";
        }

        if (string.IsNullOrWhiteSpace(PublicUrl))
        {
            return $"Thiếu biến môi trường {PublicUrlEnvName} (địa chỉ công khai của web để dựng link email).";
        }

        if (!IsValidPublicUrl(PublicUrl.Trim(), isDevelopment))
        {
            return isDevelopment
                ? $"Biến môi trường {PublicUrlEnvName} phải là URL https tuyệt đối (hoặc http://localhost khi Development)."
                : $"Biến môi trường {PublicUrlEnvName} phải là URL https tuyệt đối.";
        }

        if (!string.IsNullOrWhiteSpace(RawMaxAccounts))
        {
            if (!int.TryParse(RawMaxAccounts.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) || parsed < 0)
            {
                return $"Biến môi trường {MaxAccountsEnvName} phải là số nguyên không âm.";
            }
        }

        return null;
    }

    private static bool TryDecodeHmacKey(string raw, out int length)
    {
        var trimmed = raw.Trim();
        var buffer = new byte[trimmed.Length];
        if (!Convert.TryFromBase64String(trimmed, buffer, out length))
        {
            length = 0;
            return false;
        }

        return true;
    }

    private static bool IsValidPublicUrl(string value, bool isDevelopment)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri))
        {
            return false;
        }

        if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment) || !string.IsNullOrEmpty(uri.UserInfo))
        {
            return false;
        }

        if (uri.Scheme == Uri.UriSchemeHttps)
        {
            return true;
        }

        return isDevelopment
            && uri.Scheme == Uri.UriSchemeHttp
            && uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase);
    }
}
