using System;
using System.Net;
using LearnOps.Api.Common;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Roadmaps;
using Microsoft.EntityFrameworkCore.Migrations;
using NpgsqlTypes;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class InitialSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:account_status", "active,pending_deletion")
                .Annotation("Npgsql:Enum:item_status", "done,in_progress,todo")
                .Annotation("Npgsql:Enum:ui_language", "en,vi")
                .Annotation("Npgsql:Enum:ui_theme", "dark,light,system")
                .Annotation("Npgsql:PostgresExtension:citext", ",,")
                .Annotation("Npgsql:PostgresExtension:pgcrypto", ",,")
                .Annotation("Npgsql:PostgresExtension:unaccent", ",,");

            // unaccent() không IMMUTABLE nên không dùng thẳng trong cột tự sinh được (docs/erd.dbml).
            migrationBuilder.Sql("""
                CREATE FUNCTION public.immutable_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
                  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;
                """);

            // Bảng của BFF (ADR-0003). API không dùng nên không có trong DbContext; sửa bảng này phải viết migration tay.
            migrationBuilder.EnsureSchema(name: "bff");
            migrationBuilder.CreateTable(
                name: "sessions",
                schema: "bff",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    cookie_hash = table.Column<byte[]>(type: "bytea", nullable: false),
                    api_session_id = table.Column<Guid>(type: "uuid", nullable: false),
                    access_token_enc = table.Column<byte[]>(type: "bytea", nullable: false),
                    access_expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    refresh_token_enc = table.Column<byte[]>(type: "bytea", nullable: false),
                    token_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table => table.PrimaryKey("pk_sessions", x => x.id));
            migrationBuilder.CreateIndex("ix_sessions_cookie_hash", "sessions", "cookie_hash", schema: "bff", unique: true);
            migrationBuilder.CreateIndex("ix_sessions_api_session_id", "sessions", "api_session_id", schema: "bff");

            migrationBuilder.CreateTable(
                name: "login_lockouts",
                columns: table => new
                {
                    email = table.Column<string>(type: "citext", nullable: false),
                    ip = table.Column<IPAddress>(type: "inet", nullable: false),
                    failed_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    locked_until = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_login_lockouts", x => new { x.email, x.ip });
                });

            migrationBuilder.CreateTable(
                name: "signup_requests",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    email = table.Column<string>(type: "citext", nullable: false),
                    token_hash = table.Column<byte[]>(type: "bytea", nullable: false),
                    code_hash = table.Column<byte[]>(type: "bytea", nullable: false),
                    code_attempts = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)0),
                    code_fails_24h = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)0),
                    code_fails_since = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    code_locked_until = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    code_expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    completion_token_hash = table.Column<byte[]>(type: "bytea", nullable: true),
                    completion_expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    used_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    language = table.Column<UiLanguage>(type: "ui_language", nullable: false),
                    request_ip = table.Column<IPAddress>(type: "inet", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_signup_requests", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "users",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    email = table.Column<string>(type: "citext", nullable: false),
                    email_verified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    password_hash = table.Column<string>(type: "text", nullable: true),
                    security_stamp = table.Column<string>(type: "text", nullable: false),
                    ui_language = table.Column<UiLanguage>(type: "ui_language", nullable: false, defaultValue: UiLanguage.Vi),
                    ui_theme = table.Column<UiTheme>(type: "ui_theme", nullable: false, defaultValue: UiTheme.System),
                    ai_consent_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ai_enabled = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                    status = table.Column<AccountStatus>(type: "account_status", nullable: false, defaultValue: AccountStatus.Active),
                    deletion_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_users", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "activity_logs",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    roadmap_id = table.Column<Guid>(type: "uuid", nullable: true),
                    entity_type = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    entity_id = table.Column<Guid>(type: "uuid", nullable: false),
                    action = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    before = table.Column<string>(type: "jsonb", nullable: true),
                    after = table.Column<string>(type: "jsonb", nullable: true),
                    occurred_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_activity_logs", x => x.id);
                    table.ForeignKey(
                        name: "fk_activity_logs_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "email_outbox",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    to_email = table.Column<string>(type: "citext", nullable: false),
                    kind = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    priority = table.Column<short>(type: "smallint", nullable: false),
                    language = table.Column<UiLanguage>(type: "ui_language", nullable: false),
                    request_ip = table.Column<IPAddress>(type: "inet", nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    claimed_until = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    payload = table.Column<string>(type: "jsonb", nullable: true),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_error = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    scheduled_for = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    sent_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    attempts = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_email_outbox", x => x.id);
                    table.ForeignKey(
                        name: "fk_email_outbox_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "one_time_tokens",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    purpose = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    token_hash = table.Column<byte[]>(type: "bytea", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    used_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_one_time_tokens", x => x.id);
                    table.ForeignKey(
                        name: "fk_one_time_tokens_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "roadmaps",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    structure_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    deleted_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_roadmaps", x => x.id);
                    table.UniqueConstraint("ak_roadmaps_id_user_id", x => new { x.id, x.user_id });
                    table.ForeignKey(
                        name: "fk_roadmaps_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "sessions",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    auth_time = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    absolute_expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    user_agent = table.Column<string>(type: "character varying(400)", maxLength: 400, nullable: true),
                    ip = table.Column<IPAddress>(type: "inet", nullable: true),
                    revoked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    revoke_reason = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_sessions", x => x.id);
                    table.ForeignKey(
                        name: "fk_sessions_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "tags",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tags", x => x.id);
                    table.ForeignKey(
                        name: "fk_tags_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "weeks",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    roadmap_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    deleted_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_weeks", x => x.id);
                    table.UniqueConstraint("ak_weeks_id_roadmap_id_user_id", x => new { x.id, x.roadmap_id, x.user_id });
                    table.ForeignKey(
                        name: "fk_weeks_roadmaps_roadmap_id_user_id",
                        columns: x => new { x.roadmap_id, x.user_id },
                        principalTable: "roadmaps",
                        principalColumns: new[] { "id", "user_id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "refresh_tokens",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    session_id = table.Column<Guid>(type: "uuid", nullable: false),
                    token_hash = table.Column<byte[]>(type: "bytea", nullable: false),
                    replaced_by_id = table.Column<Guid>(type: "uuid", nullable: true),
                    used_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_refresh_tokens", x => x.id);
                    table.ForeignKey(
                        name: "fk_refresh_tokens_refresh_tokens_replaced_by_id",
                        column: x => x.replaced_by_id,
                        principalTable: "refresh_tokens",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "fk_refresh_tokens_sessions_session_id",
                        column: x => x.session_id,
                        principalTable: "sessions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "items",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    week_id = table.Column<Guid>(type: "uuid", nullable: false),
                    roadmap_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    description_md = table.Column<string>(type: "text", nullable: true),
                    resource_url = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    status = table.Column<ItemStatus>(type: "item_status", nullable: false, defaultValue: ItemStatus.Todo),
                    completed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    deleted_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    moved_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    prev_week_id = table.Column<Guid>(type: "uuid", nullable: true),
                    prev_position = table.Column<int>(type: "integer", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_items", x => x.id);
                    table.ForeignKey(
                        name: "fk_items_weeks_week_id_roadmap_id_user_id",
                        columns: x => new { x.week_id, x.roadmap_id, x.user_id },
                        principalTable: "weeks",
                        principalColumns: new[] { "id", "roadmap_id", "user_id" },
                        onDelete: ReferentialAction.Cascade);
                });

            // Xóa cứng tuần cũ chỉ xóa trắng prev_week_id, giữ mục học. EF không viết được SET NULL cho một cột.
            migrationBuilder.Sql("""
                ALTER TABLE items ADD CONSTRAINT items_prev_week_fk FOREIGN KEY (prev_week_id, roadmap_id, user_id)
                  REFERENCES weeks (id, roadmap_id, user_id) ON DELETE SET NULL (prev_week_id);
                """);

            migrationBuilder.CreateTable(
                name: "error_logs",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: true),
                    symptom = table.Column<string>(type: "text", nullable: false),
                    root_cause_md = table.Column<string>(type: "text", nullable: true),
                    fix_md = table.Column<string>(type: "text", nullable: true),
                    search_vector = table.Column<NpgsqlTsVector>(type: "tsvector", nullable: true, computedColumnSql: "to_tsvector('simple', immutable_unaccent(symptom || ' ' || coalesce(root_cause_md, '') || ' ' || coalesce(fix_md, '')))", stored: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_error_logs", x => x.id);
                    table.ForeignKey(
                        name: "fk_error_logs_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "fk_error_logs_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "notes",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: true),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    content_md = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                    search_vector = table.Column<NpgsqlTsVector>(type: "tsvector", nullable: true, computedColumnSql: "to_tsvector('simple', immutable_unaccent(coalesce(title, '') || ' ' || content_md))", stored: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_notes", x => x.id);
                    table.UniqueConstraint("ak_notes_id_user_id", x => new { x.id, x.user_id });
                    table.ForeignKey(
                        name: "fk_notes_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "fk_notes_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "error_log_tags",
                columns: table => new
                {
                    error_log_id = table.Column<Guid>(type: "uuid", nullable: false),
                    tag_id = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_error_log_tags", x => new { x.error_log_id, x.tag_id });
                    table.ForeignKey(
                        name: "fk_error_log_tags_error_logs_error_log_id",
                        column: x => x.error_log_id,
                        principalTable: "error_logs",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_error_log_tags_tags_tag_id",
                        column: x => x.tag_id,
                        principalTable: "tags",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_activity_logs_roadmap_id_occurred_at",
                table: "activity_logs",
                columns: new[] { "roadmap_id", "occurred_at" });

            migrationBuilder.CreateIndex(
                name: "ix_activity_logs_user_id_occurred_at",
                table: "activity_logs",
                columns: new[] { "user_id", "occurred_at" });

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_created_at",
                table: "email_outbox",
                column: "created_at",
                filter: "status IN ('sent', 'failed', 'expired')");

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_expires_at",
                table: "email_outbox",
                column: "expires_at",
                filter: "status IN ('queued', 'deferred', 'sending')");

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_request_ip_created_at",
                table: "email_outbox",
                columns: new[] { "request_ip", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_sent_at",
                table: "email_outbox",
                column: "sent_at",
                filter: "status = 'sent'");

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_status_priority_scheduled_for",
                table: "email_outbox",
                columns: new[] { "status", "priority", "scheduled_for" });

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_to_email_created_at",
                table: "email_outbox",
                columns: new[] { "to_email", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_email_outbox_user_id",
                table: "email_outbox",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "ix_error_log_tags_tag_id",
                table: "error_log_tags",
                column: "tag_id");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_deleted_at",
                table: "error_logs",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_item_id",
                table: "error_logs",
                column: "item_id");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_search_vector",
                table: "error_logs",
                column: "search_vector")
                .Annotation("Npgsql:IndexMethod", "gin");

            migrationBuilder.CreateIndex(
                name: "ix_error_logs_user_id_deleted_at_created_at",
                table: "error_logs",
                columns: new[] { "user_id", "deleted_at", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_items_deleted_at",
                table: "items",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_items_prev_week_id_roadmap_id_user_id",
                table: "items",
                columns: new[] { "prev_week_id", "roadmap_id", "user_id" });

            migrationBuilder.CreateIndex(
                name: "ix_items_roadmap_id_deleted_at_status",
                table: "items",
                columns: new[] { "roadmap_id", "deleted_at", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_items_updated_at",
                table: "items",
                column: "updated_at",
                filter: "moved_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_items_user_id",
                table: "items",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "ix_items_week_id_position",
                table: "items",
                columns: new[] { "week_id", "position" });

            migrationBuilder.CreateIndex(
                name: "ix_login_lockouts_updated_at",
                table: "login_lockouts",
                column: "updated_at");

            migrationBuilder.CreateIndex(
                name: "ix_notes_deleted_at",
                table: "notes",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_notes_item_id",
                table: "notes",
                column: "item_id");

            migrationBuilder.CreateIndex(
                name: "ix_notes_search_vector",
                table: "notes",
                column: "search_vector")
                .Annotation("Npgsql:IndexMethod", "gin");

            migrationBuilder.CreateIndex(
                name: "ix_notes_user_id_deleted_at_updated_at",
                table: "notes",
                columns: new[] { "user_id", "deleted_at", "updated_at" });

            migrationBuilder.CreateIndex(
                name: "ix_one_time_tokens_expires_at",
                table: "one_time_tokens",
                column: "expires_at");

            migrationBuilder.CreateIndex(
                name: "ix_one_time_tokens_token_hash",
                table: "one_time_tokens",
                column: "token_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_one_time_tokens_user_id_purpose",
                table: "one_time_tokens",
                columns: new[] { "user_id", "purpose" });

            migrationBuilder.CreateIndex(
                name: "ix_refresh_tokens_replaced_by_id",
                table: "refresh_tokens",
                column: "replaced_by_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_refresh_tokens_session_id",
                table: "refresh_tokens",
                column: "session_id");

            migrationBuilder.CreateIndex(
                name: "ix_refresh_tokens_token_hash",
                table: "refresh_tokens",
                column: "token_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_roadmaps_deleted_at",
                table: "roadmaps",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_roadmaps_user_id_deleted_at",
                table: "roadmaps",
                columns: new[] { "user_id", "deleted_at" });

            migrationBuilder.CreateIndex(
                name: "ix_sessions_revoked_at",
                table: "sessions",
                column: "revoked_at",
                filter: "revoked_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_sessions_user_id_revoked_at",
                table: "sessions",
                columns: new[] { "user_id", "revoked_at" });

            migrationBuilder.CreateIndex(
                name: "ix_signup_requests_completion_token_hash",
                table: "signup_requests",
                column: "completion_token_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_signup_requests_email_created_at",
                table: "signup_requests",
                columns: new[] { "email", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_signup_requests_expires_at",
                table: "signup_requests",
                column: "expires_at");

            migrationBuilder.CreateIndex(
                name: "ix_signup_requests_token_hash",
                table: "signup_requests",
                column: "token_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_tags_user_id_name",
                table: "tags",
                columns: new[] { "user_id", "name" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_users_email",
                table: "users",
                column: "email",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_weeks_deleted_at",
                table: "weeks",
                column: "deleted_at",
                filter: "deleted_at IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_weeks_roadmap_id_position",
                table: "weeks",
                columns: new[] { "roadmap_id", "position" });

            migrationBuilder.CreateIndex(
                name: "ix_weeks_user_id",
                table: "weeks",
                column: "user_id");

            // ADR-0002: API chỉ ghi thêm nhật ký và email; xóa là việc của job dọn (BR-36). roles.sql chạy trước
            // khi có bảng nên cấp theo schema, tới đây mới thu lại được theo từng bảng.
            migrationBuilder.Sql("""
                DO $$ BEGIN
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_api') THEN
                    REVOKE DELETE ON activity_logs, email_outbox FROM learnops_api;
                  END IF;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "activity_logs");

            migrationBuilder.DropTable(
                name: "email_outbox");

            migrationBuilder.DropTable(
                name: "error_log_tags");

            migrationBuilder.DropTable(
                name: "login_lockouts");

            migrationBuilder.DropTable(
                name: "notes");

            migrationBuilder.DropTable(
                name: "one_time_tokens");

            migrationBuilder.DropTable(
                name: "refresh_tokens");

            migrationBuilder.DropTable(
                name: "signup_requests");

            migrationBuilder.DropTable(
                name: "error_logs");

            migrationBuilder.DropTable(
                name: "tags");

            migrationBuilder.DropTable(
                name: "sessions");

            migrationBuilder.DropTable(
                name: "items");

            migrationBuilder.DropTable(
                name: "weeks");

            migrationBuilder.DropTable(
                name: "roadmaps");

            migrationBuilder.DropTable(
                name: "users");

            migrationBuilder.DropTable(name: "sessions", schema: "bff");
            migrationBuilder.DropSchema(name: "bff");
            migrationBuilder.Sql("DROP FUNCTION public.immutable_unaccent(text);");

            // EF không tự gỡ kiểu enum ở migration đầu tiên, để sót thì không chạy tiến lại được.
            migrationBuilder.Sql("DROP TYPE account_status, item_status, ui_language, ui_theme;");
        }
    }
}
