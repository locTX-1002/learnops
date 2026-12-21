using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

// Khóa ngoại ghép kèm user_id: DB tự chặn tuần hoặc mục lệch chủ sở hữu (NFR-02).
public sealed class RoadmapsConfiguration :
    IEntityTypeConfiguration<Roadmap>,
    IEntityTypeConfiguration<Week>,
    IEntityTypeConfiguration<Item>
{
    public void Configure(EntityTypeBuilder<Roadmap> builder)
    {
        builder.Property(x => x.Title).HasMaxLength(200);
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
}
