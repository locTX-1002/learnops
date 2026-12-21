using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Ký access token JWT (ES256, sống 5 phút) mang các claim tối thiểu: sub, sid, auth_time, iat, exp.</summary>
public sealed class AccessTokenIssuer(JwtSigningKey signingKey)
{
    // Tắt giờ mặc định để mọi mốc thời gian lấy hoàn toàn từ TimeProvider của bên gọi.
    private readonly JsonWebTokenHandler _handler = new() { SetDefaultTimesOnTokenCreation = false };

    public (string Token, DateTimeOffset ExpiresAt) Create(Guid userId, Guid sessionId, DateTimeOffset authTime, DateTimeOffset now)
    {
        var exp = (now + JwtOptions.AccessTokenLifetime).ToUnixTimeSeconds();
        var expiresAt = DateTimeOffset.FromUnixTimeSeconds(exp);
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = JwtOptions.Issuer,
            Audience = JwtOptions.Audience,
            SigningCredentials = signingKey.SigningCredentials,
            Claims = new Dictionary<string, object>
            {
                ["sub"] = userId.ToString(),
                ["sid"] = sessionId.ToString(),
                ["auth_time"] = authTime.ToUnixTimeSeconds(),
                ["iat"] = now.ToUnixTimeSeconds(),
                ["exp"] = exp,
            },
        };

        return (_handler.CreateToken(descriptor), expiresAt);
    }
}
