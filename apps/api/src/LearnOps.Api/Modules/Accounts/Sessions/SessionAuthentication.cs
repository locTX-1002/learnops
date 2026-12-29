using System.Security.Claims;
using LearnOps.Api.Common.Errors;
using LearnOps.Api.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace LearnOps.Api.Modules.Accounts.Sessions;

/// <summary>Đánh dấu endpoint đăng xuất: vẫn kiểm chữ ký/hạn JWT nhưng bỏ qua kiểm thu hồi phiên để đảm bảo idempotent.</summary>
public sealed class AllowRevokedSessionMetadata;

/// <summary>Đánh dấu endpoint vẫn cho phép gọi khi tài khoản đang chờ xóa 7 ngày (FR-09).</summary>
public sealed class AllowPendingDeletionMetadata;

public static class SessionAuthentication
{
    public const string LogoutPolicy = "LogoutPolicy";
    private const string PendingDeletionBlockedItem = "learnops.account_pending_deletion";

    public static void AddSessionAuth(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<JwtOptions>()
            .Configure(options => options.SigningKeyPem = configuration[JwtOptions.SigningKeyName])
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<JwtOptions>, JwtOptionsValidator>();

        services.AddSingleton(provider =>
        {
            var options = provider.GetRequiredService<IOptions<JwtOptions>>().Value;
            if (!options.TryLoadSigningKey(out var ecdsa, out var error))
            {
                throw new OptionsValidationException(JwtOptions.SigningKeyEnvName, typeof(JwtOptions), [error!]);
            }

            return new JwtSigningKey(ecdsa!);
        });

        services.AddSingleton<AccessTokenIssuer>();
        services.AddScoped<SessionService>();

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<JwtSigningKey, TimeProvider>((options, signingKey, time) =>
            {
                // Giữ nguyên tên claim chuẩn sub/sid/auth_time để WriteRateLimit và endpoint đọc thẳng.
                options.MapInboundClaims = false;
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = JwtOptions.Issuer,
                    ValidateAudience = true,
                    ValidAudience = JwtOptions.Audience,
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = signingKey.Key,
                    ValidAlgorithms = [SecurityAlgorithms.EcdsaSha256],
                    ValidateLifetime = true,
                    RequireExpirationTime = true,
                    ClockSkew = JwtOptions.ClockSkew,
                    LifetimeValidator = (notBefore, expires, _, parameters) =>
                        ValidateLifetime(notBefore, expires, parameters.ClockSkew, time),
                };

                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = context => ValidateSessionAsync(context, time),
                    OnChallenge = context =>
                    {
                        context.HandleResponse();
                        var error = context.HttpContext.Items.ContainsKey(PendingDeletionBlockedItem)
                            ? ApiError.AccountPendingDeletion
                            : ApiError.Unauthenticated;
                        return ApiProblemWriter.WriteAsync(context.HttpContext, error).AsTask();
                    },
                };
            });

        services.AddAuthorizationBuilder()
            .AddPolicy(LogoutPolicy, policy => policy.RequireAuthenticatedUser());
    }

    public static bool TryGetIds(ClaimsPrincipal principal, out Guid userId, out Guid sessionId)
    {
        userId = Guid.Empty;
        sessionId = Guid.Empty;
        return Guid.TryParse(principal.FindFirst("sub")?.Value, out userId)
            && Guid.TryParse(principal.FindFirst("sid")?.Value, out sessionId);
    }

    private static bool ValidateLifetime(DateTime? notBefore, DateTime? expires, TimeSpan skew, TimeProvider time)
    {
        if (expires is null)
        {
            return false;
        }

        var now = time.GetUtcNow();
        var expiresAt = new DateTimeOffset(DateTime.SpecifyKind(expires.Value, DateTimeKind.Utc));
        if (expiresAt <= now - skew)
        {
            return false;
        }

        if (notBefore is not null)
        {
            var notBeforeAt = new DateTimeOffset(DateTime.SpecifyKind(notBefore.Value, DateTimeKind.Utc));
            if (notBeforeAt > now + skew)
            {
                return false;
            }
        }

        return true;
    }

    private static async Task ValidateSessionAsync(TokenValidatedContext context, TimeProvider time)
    {
        if (context.Principal is null || !TryGetIds(context.Principal, out var userId, out var sessionId))
        {
            context.Fail("Invalid token claims.");
            return;
        }

        // Endpoint logout vẫn bắt buộc JWT hợp lệ và còn hạn, nhưng bỏ qua kiểm phiên đã thu hồi/hết hạn (idempotent).
        if (context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<AllowRevokedSessionMetadata>() is not null)
        {
            return;
        }

        var db = context.HttpContext.RequestServices.GetRequiredService<LearnOpsDbContext>();
        var ct = context.HttpContext.RequestAborted;
        var now = time.GetUtcNow();

        var session = await (
            from s in db.Sessions.AsNoTracking()
            join u in db.Users.AsNoTracking() on s.UserId equals u.Id
            where s.Id == sessionId
            select new
            {
                s.UserId,
                s.RevokedAt,
                s.AbsoluteExpiresAt,
                s.LastSeenAt,
                u.Status,
                u.DeletionDueAt,
            })
            .FirstOrDefaultAsync(ct);

        if (session is null
            || session.UserId != userId
            || session.RevokedAt is not null
            || SessionService.IsSessionExpired(session.LastSeenAt, session.AbsoluteExpiresAt, now))
        {
            context.Fail("Session inactive.");
            return;
        }

        if (session.Status == AccountStatus.PendingDeletion)
        {
            if (session.DeletionDueAt is not { } dueAt || dueAt <= now)
            {
                context.Fail("Account deletion window expired.");
                return;
            }

            if (context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<AllowPendingDeletionMetadata>() is null)
            {
                context.HttpContext.Items[PendingDeletionBlockedItem] = true;
                context.Fail("Account pending deletion.");
                return;
            }
        }

        // Chỉ ghi last_seen_at khi đã cách lần trước ít nhất 5 phút, dùng UPDATE có điều kiện (BR-17, TC-112).
        var staleBefore = now - JwtOptions.LastSeenUpdateInterval;
        if (session.LastSeenAt <= staleBefore)
        {
            await db.Sessions
                .Where(s => s.Id == sessionId && s.RevokedAt == null && s.LastSeenAt <= staleBefore)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastSeenAt, now), ct);
        }
    }

    private sealed class JwtOptionsValidator : IValidateOptions<JwtOptions>
    {
        public ValidateOptionsResult Validate(string? name, JwtOptions options)
        {
            if (options.TryLoadSigningKey(out var ecdsa, out var error))
            {
                ecdsa?.Dispose();
                return ValidateOptionsResult.Success;
            }

            return ValidateOptionsResult.Fail(error!);
        }
    }
}
