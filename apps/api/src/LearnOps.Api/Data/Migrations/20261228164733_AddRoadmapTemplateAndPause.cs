using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddRoadmapTemplateAndPause : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "paused_at",
                table: "roadmaps",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "template_id",
                table: "roadmaps",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            // BR-55: lộ trình tạo trước bản này lấy mã mẫu từ nhật ký lúc tạo; không còn nhật ký thì coi như tự tạo.
            // Không đụng updated_at để thứ tự danh sách giữ nguyên.
            migrationBuilder.Sql(
                """
                UPDATE roadmaps r
                SET template_id = l.after ->> 'templateId'
                FROM activity_logs l
                WHERE l.entity_type = 'roadmap'
                  AND l.action = 'created'
                  AND l.entity_id = r.id
                  AND l.user_id = r.user_id
                  AND r.template_id IS NULL
                  AND length(l.after ->> 'templateId') BETWEEN 1 AND 100;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "paused_at",
                table: "roadmaps");

            migrationBuilder.DropColumn(
                name: "template_id",
                table: "roadmaps");
        }
    }
}
