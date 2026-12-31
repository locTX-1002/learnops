using System.Net;
using LearnOps.Api.Modules.Accounts;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

public sealed class AccountsConfiguration :
    IEntityTypeConfiguration<User>,
    IEntityTypeConfiguration<OneTimeToken>,
    IEntityTypeConfiguration<SignupRequest>,
    IEntityTypeConfiguration<LoginLockout>,
    IEntityTypeConfiguration<Session>,
    IEntityTypeConfiguration<RefreshToken>,
    IEntityTypeConfiguration<DataExport>
{
    public void Configure(EntityTypeBuilder<User> builder)
    {
        builder.ToTable(table => table.HasCheckConstraint("users_daily_goal_ck", "daily_goal BETWEEN 1 AND 3"));
        builder.Property(x => x.Email).HasColumnType("citext");
        builder.Property(x => x.DisplayName).HasMaxLength(UserPreferences.MaxDisplayNameLength);
        builder.Property(x => x.UiLanguage).HasDefaultValue(Common.UiLanguage.Vi);
        builder.Property(x => x.UiTheme).HasDefaultValue(UiTheme.System);
        builder.Property(x => x.DailyGoal).HasColumnType("smallint").HasDefaultValue(UserPreferences.DefaultDailyGoal);
        builder.Property(x => x.AiEnabled).HasDefaultValue(true);
        builder.Property(x => x.Status).HasDefaultValue(AccountStatus.Active);
        builder.HasIndex(x => x.Email).IsUnique();
    }

    public void Configure(EntityTypeBuilder<OneTimeToken> builder)
    {
        builder.Property(x => x.Purpose).HasConversion<SnakeCaseEnumConverter<OneTimeTokenPurpose>>().HasMaxLength(30);
        builder.HasIndex(x => x.TokenHash).IsUnique();
        builder.HasIndex(x => new { x.UserId, x.Purpose });
        builder.HasIndex(x => x.ExpiresAt, "one_time_tokens_expires_ix");
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<SignupRequest> builder)
    {
        builder.Property(x => x.Email).HasColumnType("citext");
        builder.Property(x => x.CodeAttempts).HasDefaultValue((short)0);
        builder.Property(x => x.CodeFails24h).HasColumnName("code_fails_24h").HasDefaultValue((short)0);
        builder.HasIndex(x => x.TokenHash).IsUnique();
        builder.HasIndex(x => x.CompletionTokenHash).IsUnique();
        builder.HasIndex(x => new { x.Email, x.CreatedAt });
        builder.HasIndex(x => x.ExpiresAt, "signup_requests_expires_ix");
    }

    public void Configure(EntityTypeBuilder<LoginLockout> builder)
    {
        builder.HasKey(x => new { x.Email, x.Ip });
        builder.Property(x => x.Email).HasColumnType("citext");
        builder.Property(x => x.Ip).HasConversion(text => IPAddress.Parse(text), ip => ip.ToString());
        builder.Property(x => x.FailedCount).HasDefaultValue(0);
        builder.HasIndex(x => x.UpdatedAt, "login_lockouts_updated_ix");
    }

    public void Configure(EntityTypeBuilder<Session> builder)
    {
        builder.Property(x => x.UserAgent).HasMaxLength(400);
        builder.Property(x => x.RevokeReason).HasConversion<SnakeCaseEnumConverter<SessionRevokeReason>>().HasMaxLength(30);
        builder.HasIndex(x => new { x.UserId, x.RevokedAt });
        builder.HasIndex(x => x.RevokedAt, "sessions_revoked_ix").HasFilter("revoked_at IS NOT NULL");
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<RefreshToken> builder)
    {
        builder.HasIndex(x => x.TokenHash).IsUnique();
        builder.HasIndex(x => x.SessionId);
        builder.HasIndex(x => x.ReplacedById).IsUnique();
        builder.HasOne<Session>().WithMany().HasForeignKey(x => x.SessionId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<RefreshToken>().WithMany().HasForeignKey(x => x.ReplacedById).OnDelete(DeleteBehavior.SetNull);
    }

    public void Configure(EntityTypeBuilder<DataExport> builder)
    {
        builder.Property(x => x.Status).HasMaxLength(20);
        builder.HasIndex(x => new { x.UserId, x.ExportDate }).IsUnique();
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
