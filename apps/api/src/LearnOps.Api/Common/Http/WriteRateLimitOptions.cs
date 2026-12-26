using System.Globalization;

namespace LearnOps.Api.Common.Http;

/// <summary>Cấu hình cửa sổ giới hạn tốc độ ghi (NFR-02). Mặc định 1 phút; cho phép chỉnh ngắn hơn khi kiểm thử.</summary>
public sealed class WriteRateLimitOptions
{
    public const string WindowName = "RateLimit:WriteWindow";
    public const string WindowEnvName = "RateLimit__WriteWindow";
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan MaxWindow = TimeSpan.FromHours(1);

    public string? RawWindow { get; set; }

    public TimeSpan Window { get; set; } = DefaultWindow;

    public string? FindError()
    {
        if (!string.IsNullOrWhiteSpace(RawWindow))
        {
            if (!TimeSpan.TryParse(RawWindow.Trim(), CultureInfo.InvariantCulture, out var parsed)
                || parsed <= TimeSpan.Zero
                || parsed > MaxWindow)
            {
                return $"Biến môi trường {WindowEnvName} phải là khoảng thời gian lớn hơn 0 và không quá 1 giờ (dạng hh:mm:ss).";
            }
        }

        if (Window <= TimeSpan.Zero || Window > MaxWindow)
        {
            return $"Biến môi trường {WindowEnvName} phải là khoảng thời gian lớn hơn 0 và không quá 1 giờ (dạng hh:mm:ss).";
        }

        return null;
    }
}
