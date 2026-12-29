using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

// Khóa ngoại ghép kèm user_id: DB tự chặn tuần hoặc mục lệch chủ sở hữu (NFR-02).
public sealed class RoadmapsConfiguration :
    IEntityTypeConfiguration<Roadmap>,
    IEntityTypeConfiguration<Week>,
    IEntityTypeConfiguration<Item>,
    IEntityTypeConfiguration<ItemPlay>,
    IEntityTypeConfiguration<Homework>,
    IEntityTypeConfiguration<HomeworkCriterion>
{
    public void Configure(EntityTypeBuilder<Roadmap> builder)
    {
        builder.Property(x => x.Title).HasMaxLength(200);
        builder.Property(x => x.TemplateId).HasMaxLength(100);
        builder.Property(x => x.StructureVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.HasAlternateKey(x => new { x.Id, x.UserId });
        builder.HasIndex(x => new { x.UserId, x.DeletedAt });
        builder.HasIndex(x => x.DeletedAt, "roadmaps_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<Week> builder)
    {
        builder.Property(x => x.Name).HasMaxLength(100);
        builder.Property(x => x.RowVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.HasAlternateKey(x => new { x.Id, x.RoadmapId, x.UserId });
        builder.HasIndex(x => new { x.RoadmapId, x.Position });
        builder.HasIndex(x => x.UserId);
        builder.HasIndex(x => x.DeletedAt, "weeks_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<Roadmap>().WithMany()
            .HasForeignKey(x => new { x.RoadmapId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.UserId })
            .OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<Item> builder)
    {
        builder.Property(x => x.Title).HasMaxLength(200);
        builder.Property(x => x.ResourceUrl).HasMaxLength(2000);
        builder.Property(x => x.PlayKey).HasMaxLength(40);
        builder.HasAlternateKey(x => new { x.Id, x.UserId });
        builder.Property(x => x.Status).HasDefaultValue(ItemStatus.Todo);
        builder.Property(x => x.RowVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.HasIndex(x => new { x.WeekId, x.Position });
        builder.HasIndex(x => new { x.PrevWeekId, x.RoadmapId, x.UserId });
        builder.HasIndex(x => x.UserId);
        builder.HasIndex(x => new { x.RoadmapId, x.DeletedAt, x.Status });
        builder.HasIndex(x => x.UpdatedAt, "items_moved_ix").HasFilter("moved_batch_id IS NOT NULL");
        builder.HasIndex(x => x.DeletedAt, "items_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<Week>().WithMany()
            .HasForeignKey(x => new { x.WeekId, x.RoadmapId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.RoadmapId, x.UserId })
            .OnDelete(DeleteBehavior.Cascade);

        // EF không viết được ON DELETE SET NULL cho một cột trong khóa ghép, nên migration tạo khóa này bằng SQL.
        builder.HasOne<Week>().WithMany()
            .HasForeignKey(x => new { x.PrevWeekId, x.RoadmapId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.RoadmapId, x.UserId })
            .HasConstraintName("items_prev_week_fk")
            .OnDelete(DeleteBehavior.ClientNoAction);
    }

    public void Configure(EntityTypeBuilder<ItemPlay> builder)
    {
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.PlayKey).HasMaxLength(40);
        builder.Property(x => x.Results).HasColumnType("jsonb");
        builder.HasIndex(x => new { x.ItemId, x.UserId, x.FinishedAt });
        builder.HasIndex(x => x.UserId);
        builder.HasOne<Item>().WithMany()
            .HasForeignKey(x => new { x.ItemId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.UserId })
            .OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<Homework> builder)
    {
        builder.ToTable(table =>
        {
            table.HasCheckConstraint("homeworks_url_ck", "submission_url IS NULL OR submission_url ILIKE 'https://%'");
            table.HasCheckConstraint("homeworks_submitted_ck", "submitted_at IS NULL OR submission_url IS NOT NULL");
        });
        builder.Property(x => x.SubmissionUrl).HasMaxLength(2000);
        builder.Property(x => x.RowVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.HasAlternateKey(x => new { x.Id, x.UserId });
        builder.HasIndex(x => new { x.WeekId, x.RoadmapId, x.UserId });
        builder.HasIndex(x => new { x.RoadmapId, x.UserId });
        builder.HasIndex(x => x.UserId);
        builder.HasIndex(x => x.WeekId, "homeworks_week_live_ux").IsUnique().HasFilter("deleted_at IS NULL");
        builder.HasIndex(x => x.DeletedAt, "homeworks_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<Week>().WithMany()
            .HasForeignKey(x => new { x.WeekId, x.RoadmapId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.RoadmapId, x.UserId })
            .OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<HomeworkCriterion> builder)
    {
        builder.ToTable("homework_criteria");
        builder.Property(x => x.Title).HasMaxLength(300);
        builder.Property(x => x.IsMet).HasDefaultValue(false);
        builder.HasIndex(x => new { x.HomeworkId, x.Position });
        builder.HasIndex(x => new { x.HomeworkId, x.UserId });
        builder.HasIndex(x => x.UserId);
        builder.HasIndex(x => x.ItemId);
        builder.HasOne<Homework>().WithMany()
            .HasForeignKey(x => new { x.HomeworkId, x.UserId })
            .HasPrincipalKey(x => new { x.Id, x.UserId })
            .OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.ItemId).OnDelete(DeleteBehavior.SetNull);
    }
}
