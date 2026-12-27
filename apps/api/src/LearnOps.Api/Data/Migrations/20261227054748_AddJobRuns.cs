using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddJobRuns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "job_runs",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    job = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    started_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    finished_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    succeeded = table.Column<bool>(type: "boolean", nullable: false),
                    failed_steps = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_job_runs", x => x.id);
                    table.CheckConstraint("job_runs_failed_steps_ck", "succeeded = (failed_steps IS NULL)");
                    table.CheckConstraint("job_runs_job_ck", "job IN ('cleanup', 'backup')");
                    table.CheckConstraint("job_runs_time_ck", "finished_at >= started_at");
                });

            migrationBuilder.CreateIndex(
                name: "ix_job_runs_finished_at",
                table: "job_runs",
                column: "finished_at");

            migrationBuilder.CreateIndex(
                name: "ix_job_runs_job_finished_at",
                table: "job_runs",
                columns: new[] { "job", "finished_at" });

            // Quyền mặc định cấp cả sửa, xóa; bảng này chỉ thêm (NFR-10). db/roles.sql giữ cùng quy tắc khi chạy lại.
            migrationBuilder.Sql("""
                DO $$ BEGIN
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_api') THEN
                    REVOKE INSERT, UPDATE, DELETE ON public.job_runs FROM learnops_api;
                  END IF;
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_job') THEN
                    REVOKE UPDATE ON public.job_runs FROM learnops_job;
                  END IF;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "job_runs");
        }
    }
}
