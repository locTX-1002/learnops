using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddUserDisplayName : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Thêm cột cho phép NULL trước để điền dữ liệu cũ rồi mới khóa NOT NULL, không để default trên bảng.
            migrationBuilder.AddColumn<string>(
                name: "display_name",
                table: "users",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.Sql(
                "UPDATE users SET display_name = left(split_part(email::text, '@', 1), 50) WHERE display_name IS NULL;");

            migrationBuilder.AlterColumn<string>(
                name: "display_name",
                table: "users",
                type: "character varying(50)",
                maxLength: 50,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(50)",
                oldMaxLength: 50,
                oldNullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "display_name",
                table: "users");
        }
    }
}
