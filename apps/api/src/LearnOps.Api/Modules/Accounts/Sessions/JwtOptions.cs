using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;

namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Cấu hình JWT (ES256) và vòng đời phiên đăng nhập (FR-12, BR-17, BR-18, ADR-0003).</summary>
public sealed class JwtOptions
{
    public const string SigningKeyName = "Auth:JwtSigningKey";
    public const string SigningKeyEnvName = "Auth__JwtSigningKey";
    public const string Issuer = "learnops-api";
    public const string Audience = "learnops-bff";
    private const string NistP256Oid = "1.2.840.10045.3.1.7";

    public static readonly TimeSpan AccessTokenLifetime = TimeSpan.FromMinutes(5);
    public static readonly TimeSpan ClockSkew = TimeSpan.FromSeconds(30);
    public static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(7);
    public static readonly TimeSpan SessionIdleTimeout = TimeSpan.FromDays(7);
    public static readonly TimeSpan SessionAbsoluteLifetime = TimeSpan.FromDays(90);
    public static readonly TimeSpan LastSeenUpdateInterval = TimeSpan.FromMinutes(5);

    public string? SigningKeyPem { get; set; }

    public bool TryLoadSigningKey(out ECDsa? ecdsa, out string? error) =>
        TryLoadSigningKey(SigningKeyPem, out ecdsa, out error);

    /// <summary>Đọc khóa riêng ECDSA P-256 dạng PEM; tuyệt đối không chép giá trị khóa vào thông báo lỗi.</summary>
    public static bool TryLoadSigningKey(string? rawPem, out ECDsa? ecdsa, out string? error)
    {
        ecdsa = null;
        if (string.IsNullOrWhiteSpace(rawPem))
        {
            error = $"Thiếu biến môi trường {SigningKeyEnvName} (khóa riêng P-256 dạng PEM; xem .env.example).";
            return false;
        }

        // File .env đọc từng dòng nên cho phép viết dấu xuống dòng dạng \n trên một dòng.
        var normalized = rawPem.Trim().Replace("\\n", "\n", StringComparison.Ordinal);
        var candidate = ECDsa.Create();
        try
        {
            candidate.ImportFromPem(normalized);
            var parameters = candidate.ExportParameters(includePrivateParameters: true);
            if (parameters.D is not { Length: > 0 }
                || candidate.KeySize != 256
                || parameters.Curve.Oid?.Value != NistP256Oid)
            {
                candidate.Dispose();
                error = $"Biến môi trường {SigningKeyEnvName} phải là khóa riêng ECDSA P-256 (prime256v1) hợp lệ dạng PEM.";
                return false;
            }

            ecdsa = candidate;
            error = null;
            return true;
        }
        catch (Exception ex) when (ex is ArgumentException or CryptographicException)
        {
            candidate.Dispose();
            error = $"Biến môi trường {SigningKeyEnvName} không đúng định dạng khóa riêng PEM.";
            return false;
        }
    }
}

/// <summary>Giữ khóa ECDSA P-256 sống suốt vòng đời API để ký và kiểm JWT ES256.</summary>
public sealed class JwtSigningKey : IDisposable
{
    private readonly ECDsa _ecdsa;

    public JwtSigningKey(ECDsa ecdsa)
    {
        _ecdsa = ecdsa;
        // Tắt cache signature provider để tránh giữ tham chiếu tới ECDsa đã Dispose giữa các host test.
        Key = new ECDsaSecurityKey(ecdsa)
        {
            CryptoProviderFactory = new CryptoProviderFactory { CacheSignatureProviders = false },
        };
        SigningCredentials = new SigningCredentials(Key, SecurityAlgorithms.EcdsaSha256);
    }

    public ECDsaSecurityKey Key { get; }

    public SigningCredentials SigningCredentials { get; }

    public void Dispose() => _ecdsa.Dispose();
}
