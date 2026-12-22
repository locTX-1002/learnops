using System.Buffers.Binary;
using System.Buffers.Text;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>Tạo token, vé, mã 6 số, hash, HMAC, che email và khóa advisory lock cho đăng ký (BR-45).</summary>
public static class SignupCrypto
{
    public static string GenerateLinkToken() =>
        SignupPolicy.LinkTokenPrefix + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(SignupPolicy.RandomTokenBytes));

    public static string GenerateCompletionToken() =>
        SignupPolicy.CompletionTokenPrefix + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(SignupPolicy.RandomTokenBytes));

    public static string GenerateCode() =>
        RandomNumberGenerator.GetInt32(0, SignupPolicy.CodeUpperBound).ToString("D6", CultureInfo.InvariantCulture);

    public static string GenerateSecurityStamp() =>
        Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(SignupPolicy.RandomTokenBytes));

    public static byte[] HashToken(string rawToken) =>
        SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));

    public static byte[] HashRandomToken() =>
        SHA256.HashData(RandomNumberGenerator.GetBytes(SignupPolicy.RandomTokenBytes));

    /// <summary>HMAC-SHA256(khóa, "{id dòng}:{mã}") để mã này không dùng lại được cho dòng khác (BR-45).</summary>
    public static byte[] HashCode(byte[] hmacKey, Guid signupRequestId, string code) =>
        HMACSHA256.HashData(hmacKey, Encoding.UTF8.GetBytes($"{signupRequestId}:{code}"));

    public static byte[] HashRandomCode(byte[] hmacKey) =>
        HMACSHA256.HashData(hmacKey, RandomNumberGenerator.GetBytes(SignupPolicy.RandomTokenBytes));

    public static bool IsValidSixAsciiDigits(string? code) =>
        code is { Length: SignupPolicy.CodeLength } && code.All(char.IsAsciiDigit);

    /// <summary>Che email theo mẫu spec: giữ 2 ký tự đầu (hoặc 1 nếu tên ngắn hơn 3), phần còn lại ***, giữ nguyên tên miền.</summary>
    public static string MaskEmail(string email)
    {
        var at = email.IndexOf('@');
        if (at <= 0)
        {
            return "***";
        }

        var local = email.AsSpan(0, at);
        var domain = email.AsSpan(at);
        var keep = local.Length < 3 ? 1 : 2;
        return string.Concat(local[..keep], "***", domain);
    }

    /// <summary>Khóa giao dịch 64-bit theo email chuẩn hóa chữ thường (khớp so sánh citext).</summary>
    public static long AdvisoryLockKey(string scope, string email)
    {
        var input = $"{scope}:{email.Trim().ToLowerInvariant()}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return BinaryPrimitives.ReadInt64BigEndian(hash);
    }
}
