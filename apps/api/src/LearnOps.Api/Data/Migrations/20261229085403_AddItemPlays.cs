using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddItemPlays : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "play_key",
                table: "items",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddUniqueConstraint(
                name: "ak_items_id_user_id",
                table: "items",
                columns: new[] { "id", "user_id" });

            migrationBuilder.CreateTable(
                name: "item_plays",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    play_key = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    results = table.Column<string>(type: "jsonb", nullable: false),
                    track = table.Column<short[]>(type: "smallint[]", nullable: true),
                    finished_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_item_plays", x => x.id);
                    table.ForeignKey(
                        name: "fk_item_plays_items_item_id_user_id",
                        columns: x => new { x.item_id, x.user_id },
                        principalTable: "items",
                        principalColumns: new[] { "id", "user_id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_item_plays_item_id_user_id_finished_at",
                table: "item_plays",
                columns: new[] { "item_id", "user_id", "finished_at" });

            migrationBuilder.CreateIndex(
                name: "ix_item_plays_user_id",
                table: "item_plays",
                column: "user_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "item_plays");

            migrationBuilder.DropUniqueConstraint(
                name: "ak_items_id_user_id",
                table: "items");

            migrationBuilder.DropColumn(
                name: "play_key",
                table: "items");
        }
    }
}
