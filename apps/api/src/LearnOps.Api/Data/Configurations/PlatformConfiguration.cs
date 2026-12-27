using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Ops;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

public sealed class PlatformConfiguration :
    IEntityTypeConfiguration<OutboxEmail>,
    IEntityTypeConfiguration<ActivityLog>,
    IEntityTypeConfiguration<JobRun>
{
    public void Configure(EntityTypeBuilder<OutboxEmail> builder)
    {
        builder.Property(x => x.ToEmail).HasColumnType("citext");
        builder.Property(x => x.Kind).HasConversion<SnakeCaseEnumConverter<EmailKind>>().HasMaxLength(30);
        builder.Property(x => x.Status).HasConversion<SnakeCaseEnumConverter<EmailStatus>>().HasMaxLength(20);
        builder.Property(x => x.Payload).HasColumnType("jsonb");
        builder.Property(x => x.LastError).HasMaxLength(500);
        builder.Property(x => x.Attempts).HasDefaultValue(0);
        builder.HasIndex(x => new { x.Status, x.Priority, x.ScheduledFor });
        builder.HasIndex(x => new { x.ToEmail, x.CreatedAt });
        builder.HasIndex(x => new { x.RequestIp, x.CreatedAt });
        builder.HasIndex(x => x.UserId);
        builder.HasIndex(x => x.SentAt, "email_outbox_sent_ix").HasFilter("status = 'sent'");
        builder.HasIndex(x => x.CreatedAt, "email_outbox_done_ix").HasFilter("status IN ('sent', 'failed', 'expired')");
        builder.HasIndex(x => x.ExpiresAt, "email_outbox_pending_ix").HasFilter("status IN ('queued', 'deferred', 'sending')");
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.SetNull);
    }

    public void Configure(EntityTypeBuilder<JobRun> builder)
    {
        builder.ToTable(table =>
        {
            table.HasCheckConstraint("job_runs_job_ck", "job IN ('cleanup', 'backup')");
            table.HasCheckConstraint("job_runs_time_ck", "finished_at >= started_at");
            table.HasCheckConstraint("job_runs_failed_steps_ck", "succeeded = (failed_steps IS NULL)");
        });
        builder.Property(x => x.Job).HasConversion<SnakeCaseEnumConverter<JobKind>>().HasMaxLength(20);
        builder.Property(x => x.FailedSteps).HasMaxLength(JobRun.MaxFailedStepsLength);
        builder.HasIndex(x => new { x.Job, x.FinishedAt });
        builder.HasIndex(x => x.FinishedAt);
    }

    public void Configure(EntityTypeBuilder<ActivityLog> builder)
    {
        builder.Property(x => x.EntityType).HasConversion<SnakeCaseEnumConverter<ActivityEntityType>>().HasMaxLength(20);
        builder.Property(x => x.Action).HasConversion<SnakeCaseEnumConverter<ActivityAction>>().HasMaxLength(30);
        builder.Property(x => x.Before).HasColumnType("jsonb");
        builder.Property(x => x.After).HasColumnType("jsonb");
        builder.HasIndex(x => new { x.UserId, x.OccurredAt });
        builder.HasIndex(x => new { x.RoadmapId, x.OccurredAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
