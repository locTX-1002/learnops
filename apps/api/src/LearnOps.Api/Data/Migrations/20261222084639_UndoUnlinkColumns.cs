using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class UndoUnlinkColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "deleted_batch_id",
                table: "notes",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "prev_item_id",
                table: "notes",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "unlinked_at",
                table: "notes",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "unlinked_batch_id",
                table: "notes",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "deleted_batch_id",
                table: "error_logs",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "prev_item_id",
                table: "error_logs",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "unlinked_at",
                table: "error_logs",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "unlinked_batch_id",
                table: "error_logs",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_notes_prev_item_id",
                table: "notes",
                column: "prev_item_id");

            migrationBuilder.CreateIndex(
                name: "ix_notes_unlinked_at",
                table: "notes",
                column: "unlinked_at",
                filter: "unlinked_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_prev_item_id",
                table: "error_logs",
                column: "prev_item_id");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_unlinked_at",
                table: "error_logs",
                column: "unlinked_at",
                filter: "unlinked_batch_id IS NOT NULL");

            migrationBuilder.AddForeignKey(
                name: "fk_error_logs_items_prev_item_id",
                table: "error_logs",
                column: "prev_item_id",
                principalTable: "items",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "fk_notes_items_prev_item_id",
                table: "notes",
                column: "prev_item_id",
                principalTable: "items",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_error_logs_items_prev_item_id",
                table: "error_logs");

            migrationBuilder.DropForeignKey(
                name: "fk_notes_items_prev_item_id",
                table: "notes");

            migrationBuilder.DropIndex(
                name: "ix_notes_prev_item_id",
                table: "notes");

            migrationBuilder.DropIndex(
                name: "ix_notes_unlinked_at",
                table: "notes");

            migrationBuilder.DropIndex(
                name: "ix_error_logs_prev_item_id",
                table: "error_logs");

            migrationBuilder.DropIndex(
                name: "ix_error_logs_unlinked_at",
                table: "error_logs");

            migrationBuilder.DropColumn(
                name: "deleted_batch_id",
                table: "notes");

            migrationBuilder.DropColumn(
                name: "prev_item_id",
                table: "notes");

            migrationBuilder.DropColumn(
                name: "unlinked_at",
                table: "notes");

            migrationBuilder.DropColumn(
                name: "unlinked_batch_id",
                table: "notes");

            migrationBuilder.DropColumn(
                name: "deleted_batch_id",
                table: "error_logs");

            migrationBuilder.DropColumn(
                name: "prev_item_id",
                table: "error_logs");

            migrationBuilder.DropColumn(
                name: "unlinked_at",
                table: "error_logs");

            migrationBuilder.DropColumn(
                name: "unlinked_batch_id",
                table: "error_logs");
        }
    }
}
