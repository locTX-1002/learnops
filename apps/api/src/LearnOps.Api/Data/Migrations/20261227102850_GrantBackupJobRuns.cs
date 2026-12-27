using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class GrantBackupJobRuns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // roles.sql chạy trước migration thì chưa có bảng để cấp quyền này (ADR-0005).
            migrationBuilder.Sql("""
                DO $$ BEGIN
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_backup') THEN
                    GRANT INSERT ON public.job_runs TO learnops_backup;
                  END IF;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$ BEGIN
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_backup') THEN
                    REVOKE INSERT ON public.job_runs FROM learnops_backup;
                  END IF;
                END $$;
                """);
        }
    }
}
