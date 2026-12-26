using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LearnOps.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PurgeRoadmapHistoryFunction : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // API vẫn không có quyền DELETE activity_logs (ADR-0002). Hàm chạy bằng quyền user chủ nhưng chỉ xóa lịch sử của
            // một lộ trình đang ở thùng rác, đúng chủ (BR-22). Cố định search_path để không ai chèn bảng giả vào giữa.
            migrationBuilder.Sql("""
                CREATE FUNCTION public.purge_trashed_roadmap_history(p_user_id uuid, p_roadmap_id uuid)
                RETURNS integer
                LANGUAGE plpgsql
                SECURITY DEFINER
                SET search_path = pg_catalog, pg_temp
                AS $$
                DECLARE
                  removed integer;
                BEGIN
                  -- Khóa lộ trình trước để Hoàn tác không chen vào giữa lúc kiểm và lúc xóa (BR-23).
                  PERFORM 1 FROM public.roadmaps
                  WHERE id = p_roadmap_id AND user_id = p_user_id AND deleted_at IS NOT NULL
                  FOR UPDATE;
                  IF NOT FOUND THEN
                    RETURN 0;
                  END IF;

                  DELETE FROM public.activity_logs
                  WHERE roadmap_id = p_roadmap_id AND user_id = p_user_id;
                  GET DIAGNOSTICS removed = ROW_COUNT;
                  RETURN removed;
                END $$;

                REVOKE ALL ON FUNCTION public.purge_trashed_roadmap_history(uuid, uuid) FROM PUBLIC;

                DO $$ BEGIN
                  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learnops_api') THEN
                    GRANT EXECUTE ON FUNCTION public.purge_trashed_roadmap_history(uuid, uuid) TO learnops_api;
                  END IF;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP FUNCTION public.purge_trashed_roadmap_history(uuid, uuid);");
        }
    }
}
