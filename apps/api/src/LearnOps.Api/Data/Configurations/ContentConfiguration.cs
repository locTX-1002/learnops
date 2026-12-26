using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

public sealed class ContentConfiguration :
    IEntityTypeConfiguration<ErrorLog>,
    IEntityTypeConfiguration<Tag>,
    IEntityTypeConfiguration<ErrorLogTag>,
    IEntityTypeConfiguration<Note>
{
    public void Configure(EntityTypeBuilder<ErrorLog> builder)
    {
        builder.Property(x => x.RowVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.Property(x => x.SearchVector).IsRequired(false).HasComputedColumnSql(
            "to_tsvector('simple', immutable_unaccent(symptom || ' ' || coalesce(root_cause_md, '') || ' ' || coalesce(fix_md, '')))",
            stored: true);
        builder.HasIndex(x => new { x.UserId, x.DeletedAt, x.CreatedAt });
        builder.HasIndex(x => new { x.UserId, x.DeletedAt, x.UpdatedAt });
        builder.HasIndex(x => x.ItemId);
        builder.HasIndex(x => x.PrevItemId);
        builder.HasIndex(x => x.SearchVector).HasMethod("gin");
        builder.HasIndex(x => x.UnlinkedAt, "error_logs_unlinked_ix").HasFilter("unlinked_batch_id IS NOT NULL");
        builder.HasIndex(x => x.DeletedAt, "error_logs_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.ItemId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.PrevItemId).OnDelete(DeleteBehavior.SetNull);
    }

    public void Configure(EntityTypeBuilder<Tag> builder)
    {
        builder.Property(x => x.Name).HasMaxLength(30);
        builder.HasIndex(x => new { x.UserId, x.Name }).IsUnique();
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<ErrorLogTag> builder)
    {
        builder.HasKey(x => new { x.ErrorLogId, x.TagId });
        builder.HasIndex(x => x.TagId);
        builder.HasOne<ErrorLog>().WithMany().HasForeignKey(x => x.ErrorLogId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Tag>().WithMany().HasForeignKey(x => x.TagId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<Note> builder)
    {
        builder.Property(x => x.Title).HasMaxLength(200);
        builder.Property(x => x.ContentMd).HasDefaultValue("");
        builder.Property(x => x.RowVersion).HasDefaultValue(0).IsConcurrencyToken();
        builder.Property(x => x.SearchVector).IsRequired(false).HasComputedColumnSql(
            "to_tsvector('simple', immutable_unaccent(coalesce(title, '') || ' ' || content_md))", stored: true);
        builder.HasAlternateKey(x => new { x.Id, x.UserId });
        builder.HasIndex(x => new { x.UserId, x.DeletedAt, x.UpdatedAt });
        builder.HasIndex(x => x.ItemId);
        builder.HasIndex(x => x.PrevItemId);
        builder.HasIndex(x => x.SearchVector).HasMethod("gin");
        builder.HasIndex(x => x.UnlinkedAt, "notes_unlinked_ix").HasFilter("unlinked_batch_id IS NOT NULL");
        builder.HasIndex(x => x.DeletedAt, "notes_trash_ix").HasFilter("deleted_at IS NOT NULL");
        builder.HasQueryFilter(x => x.DeletedAt == null);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.ItemId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.PrevItemId).OnDelete(DeleteBehavior.SetNull);
    }
}
