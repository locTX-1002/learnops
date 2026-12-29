using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.Notes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LearnOps.Api.Data.Configurations;

public sealed class AiConfiguration :
    IEntityTypeConfiguration<AiQuestionSet>,
    IEntityTypeConfiguration<AiQuestion>,
    IEntityTypeConfiguration<AiUsageDaily>,
    IEntityTypeConfiguration<SystemFlag>
{
    public void Configure(EntityTypeBuilder<AiQuestionSet> builder)
    {
        builder.Property(x => x.Provider).HasMaxLength(30);
        builder.Property(x => x.Model).HasMaxLength(80);
        builder.Property(x => x.PromptVersion).HasMaxLength(20);
        builder.Property(x => x.Language).HasMaxLength(5);
        builder.Property(x => x.Status).HasMaxLength(20).HasDefaultValue("pending");
        builder.HasIndex(x => new { x.NoteId, x.CreatedAt });
        builder.HasIndex(x => x.UserId);
        // Mỗi ghi chú chỉ một lần sinh đang chạy (FR-08).
        builder.HasIndex(x => x.NoteId).IsUnique().HasFilter("status = 'pending'");
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Note>()
            .WithMany()
            .HasForeignKey(x => new { x.NoteId, x.UserId })
            .HasPrincipalKey(n => new { n.Id, n.UserId })
            .OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<AiQuestion> builder)
    {
        builder.HasIndex(x => new { x.QuestionSetId, x.Position });
        builder.HasOne<AiQuestionSet>().WithMany().HasForeignKey(x => x.QuestionSetId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<AiUsageDaily> builder)
    {
        builder.HasKey(x => new { x.UserId, x.UsageDate });
        builder.Property(x => x.TokensUsed).HasDefaultValue(0);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<SystemFlag> builder)
    {
        builder.HasKey(x => x.Key);
        builder.Property(x => x.Key).HasMaxLength(50);
    }
}
