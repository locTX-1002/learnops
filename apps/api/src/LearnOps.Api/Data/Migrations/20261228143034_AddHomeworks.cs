using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddHomeworks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "homeworks",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    week_id = table.Column<Guid>(type: "uuid", nullable: false),
                    roadmap_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    brief_md = table.Column<string>(type: "text", nullable: false),
                    hint_start_md = table.Column<string>(type: "text", nullable: true),
                    hint_pitfall_md = table.Column<string>(type: "text", nullable: true),
                    sample_md = table.Column<string>(type: "text", nullable: true),
                    submission_url = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    submitted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    deleted_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_homeworks", x => x.id);
                    table.UniqueConstraint("ak_homeworks_id_user_id", x => new { x.id, x.user_id });
                    table.CheckConstraint("homeworks_submitted_ck", "submitted_at IS NULL OR submission_url IS NOT NULL");
                    table.CheckConstraint("homeworks_url_ck", "submission_url IS NULL OR submission_url ILIKE 'https://%'");
                    table.ForeignKey(
                        name: "fk_homeworks_weeks_week_id_roadmap_id_user_id",
                        columns: x => new { x.week_id, x.roadmap_id, x.user_id },
                        principalTable: "weeks",
                        principalColumns: new[] { "id", "roadmap_id", "user_id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "homework_criteria",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    homework_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    title = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    is_met = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_homework_criteria", x => x.id);
                    table.ForeignKey(
                        name: "fk_homework_criteria_homeworks_homework_id_user_id",
                        columns: x => new { x.homework_id, x.user_id },
                        principalTable: "homeworks",
                        principalColumns: new[] { "id", "user_id" },
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_homework_criteria_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "ix_homework_criteria_homework_id_position",
                table: "homework_criteria",
                columns: new[] { "homework_id", "position" });

            migrationBuilder.CreateIndex(
                name: "ix_homework_criteria_homework_id_user_id",
                table: "homework_criteria",
                columns: new[] { "homework_id", "user_id" });

            migrationBuilder.CreateIndex(
                name: "ix_homework_criteria_item_id",
                table: "homework_criteria",
                column: "item_id");

            migrationBuilder.CreateIndex(
                name: "ix_homework_criteria_user_id",
                table: "homework_criteria",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "ix_homeworks_deleted_at",
                table: "homeworks",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_homeworks_roadmap_id_user_id",
                table: "homeworks",
                columns: new[] { "roadmap_id", "user_id" });

            migrationBuilder.CreateIndex(
                name: "ix_homeworks_user_id",
                table: "homeworks",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "ix_homeworks_week_id",
                table: "homeworks",
                column: "week_id",
                unique: true,
                filter: "deleted_at IS NULL");

            migrationBuilder.CreateIndex(
                name: "ix_homeworks_week_id_roadmap_id_user_id",
                table: "homeworks",
                columns: new[] { "week_id", "roadmap_id", "user_id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "homework_criteria");

            migrationBuilder.DropTable(
                name: "homeworks");
        }
    }
}
