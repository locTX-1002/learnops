using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Review;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

public sealed class ReviewConfiguration :
    IEntityTypeConfiguration<ReviewCard>,
    IEntityTypeConfiguration<ReviewLog>
{
    public void Configure(EntityTypeBuilder<ReviewCard> builder)
    {
        builder.ToTable("review_cards");
        builder.Property(x => x.SourceType).HasConversion<SnakeCaseEnumConverter<ReviewSourceType>>().HasMaxLength(20);
        builder.Property(x => x.SourceKey).HasMaxLength(80).HasDefaultValue("");
        builder.Property(x => x.State).HasConversion<SnakeCaseEnumConverter<ReviewCardState>>().HasMaxLength(20).HasDefaultValue(ReviewCardState.Learning);
        builder.Property(x => x.Stability).HasColumnType("double precision");
        builder.Property(x => x.Difficulty).HasColumnType("double precision");
        builder.Property(x => x.Reps).HasDefaultValue(0);
        builder.Property(x => x.Lapses).HasDefaultValue(0);
        builder.Property(x => x.Version).HasDefaultValue(0).IsConcurrencyToken();
        builder.HasIndex(x => new { x.UserId, x.SourceType, x.SourceId, x.SourceKey }).IsUnique();
        builder.HasIndex(x => new { x.UserId, x.NextReviewAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<ReviewLog> builder)
    {
        builder.ToTable("review_logs", table =>
        {
            table.HasCheckConstraint("review_logs_rating_ck", "rating BETWEEN 1 AND 4");
        });
        builder.Property(x => x.Rating).HasColumnType("smallint");
        builder.Property(x => x.StateBefore).HasConversion<SnakeCaseEnumConverter<ReviewCardState>>().HasMaxLength(20);
        builder.Property(x => x.StateAfter).HasConversion<SnakeCaseEnumConverter<ReviewCardState>>().HasMaxLength(20);
        builder.Property(x => x.IntervalMinutes).HasColumnType("integer");
        builder.HasIndex(x => new { x.UserId, x.ReviewedAt });
        builder.HasIndex(x => x.ReviewCardId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<ReviewCard>().WithMany().HasForeignKey(x => x.ReviewCardId).OnDelete(DeleteBehavior.Cascade);
    }
}
