using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.ErrorLogs;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Ops;
using LearnOps.Api.Modules.Review;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace LearnOps.Api.Data;

/// <summary>Bảng đợt 1 của docs/erd.dbml. Schema bff chỉ có trong migration, API không đọc/ghi (ADR-0002).</summary>
public sealed class LearnOpsDbContext(DbContextOptions<LearnOpsDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();

    public DbSet<DataExport> DataExports => Set<DataExport>();

    public DbSet<OneTimeToken> OneTimeTokens => Set<OneTimeToken>();

    public DbSet<SignupRequest> SignupRequests => Set<SignupRequest>();

    public DbSet<LoginLockout> LoginLockouts => Set<LoginLockout>();

    public DbSet<Session> Sessions => Set<Session>();

    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    public DbSet<Roadmap> Roadmaps => Set<Roadmap>();

    public DbSet<Week> Weeks => Set<Week>();

    public DbSet<Item> Items => Set<Item>();

    public DbSet<ItemPlay> ItemPlays => Set<ItemPlay>();

    public DbSet<Homework> Homeworks => Set<Homework>();

    public DbSet<HomeworkCriterion> HomeworkCriteria => Set<HomeworkCriterion>();

    public DbSet<ErrorLog> ErrorLogs => Set<ErrorLog>();

    public DbSet<Tag> Tags => Set<Tag>();

    public DbSet<ErrorLogTag> ErrorLogTags => Set<ErrorLogTag>();

    public DbSet<Note> Notes => Set<Note>();

    public DbSet<OutboxEmail> EmailOutbox => Set<OutboxEmail>();

    public DbSet<JobRun> JobRuns => Set<JobRun>();

    public DbSet<ActivityLog> ActivityLogs => Set<ActivityLog>();

    public DbSet<AiQuestionSet> AiQuestionSets => Set<AiQuestionSet>();

    public DbSet<AiQuestion> AiQuestions => Set<AiQuestion>();

    public DbSet<AiUsageDaily> AiUsageDaily => Set<AiUsageDaily>();

    public DbSet<SystemFlag> SystemFlags => Set<SystemFlag>();

    public DbSet<ReviewCard> ReviewCards => Set<ReviewCard>();

    public DbSet<ReviewLog> ReviewLogs => Set<ReviewLog>();

    // Index khai báo tay đúng theo ERD, không để EF tự thêm index cho khóa ngoại.
    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder) =>
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresExtension("citext");
        modelBuilder.HasPostgresExtension("pgcrypto");
        modelBuilder.HasPostgresExtension("unaccent");
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(LearnOpsDbContext).Assembly);
    }
}
