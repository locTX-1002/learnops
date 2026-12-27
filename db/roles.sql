-- 3 user runtime và 1 user sao lưu của LearnOps, quyền tối thiểu (ADR-0002, ADR-0005). Chạy bằng user chủ DB, chạy lại nhiều lần được.
-- Chạy trước hay sau migration đều được. Phải cùng user với migration vì ALTER DEFAULT PRIVILEGES
-- chỉ áp cho bảng do chính user đang chạy tạo ra.
-- Lệnh chạy ở local: xem README.
-- Mật khẩu không nằm ở đây. User mới chưa có mật khẩu nên chưa đăng nhập được, đặt riêng bằng lệnh \password.

BEGIN;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['learnops_api', 'learnops_bff', 'learnops_job', 'learnops_backup'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = name) THEN
      EXECUTE format('CREATE ROLE %I LOGIN', name);
    END IF;
  END LOOP;
END $$;

CREATE SCHEMA IF NOT EXISTS bff;

-- Mặc định ai cũng vào được schema public; bỏ để learnops_bff không thấy gì ở đó.
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- API và job: đọc/ghi dữ liệu, không đổi cấu trúc. Cấp DELETE theo schema vì API có xóa thật (tag của lỗi,
-- khóa đăng nhập, yêu cầu đăng ký đã dùng); bảng API không được xóa (activity_logs, email_outbox) thì migration
-- tạo bảng và đoạn REVOKE bên dưới (khi chạy lại file) thu lại quyền DELETE của learnops_api; DatabaseRoleTests giữ quy tắc này.
GRANT USAGE ON SCHEMA public TO learnops_api, learnops_job;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO learnops_api, learnops_job;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO learnops_api, learnops_job;
-- Chạy lại file sau migration thì dòng GRANT ở trên cấp lại DELETE, nên thu lại ngay (bảng đã có).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activity_logs', 'email_outbox'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE DELETE ON public.%I FROM learnops_api', t);
    END IF;
  END LOOP;
END $$;
-- job_runs chỉ thêm: job ghi kết quả và dọn dòng cũ, không ai sửa; API chỉ đọc (NFR-10).
DO $$
BEGIN
  IF to_regclass('public.job_runs') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON public.job_runs FROM learnops_api;
    REVOKE UPDATE ON public.job_runs FROM learnops_job;
  END IF;
END $$;
-- Ngoại lệ duy nhất: xóa vĩnh viễn lộ trình thì xóa lịch sử của nó qua hàm hẹp này (BR-22), không cấp DELETE cho cả bảng.
DO $$
BEGIN
  IF to_regprocedure('public.purge_trashed_roadmap_history(uuid, uuid)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.purge_trashed_roadmap_history(uuid, uuid) TO learnops_api;
  END IF;
END $$;
-- Cột identity (EF dùng) không cần quyền này; cột serial (SQL viết tay) thì cần, thiếu là INSERT lỗi.
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO learnops_api, learnops_job;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO learnops_api, learnops_job;

-- BFF: chỉ schema bff.
GRANT USAGE ON SCHEMA bff TO learnops_bff, learnops_job;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA bff TO learnops_bff;
ALTER DEFAULT PRIVILEGES IN SCHEMA bff
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO learnops_bff;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA bff TO learnops_bff;
ALTER DEFAULT PRIVILEGES IN SCHEMA bff
  GRANT USAGE ON SEQUENCES TO learnops_bff;

-- Job chỉ dọn dòng phiên sót (BR-36).
GRANT SELECT, DELETE ON ALL TABLES IN SCHEMA bff TO learnops_job;
ALTER DEFAULT PRIVILEGES IN SCHEMA bff
  GRANT SELECT, DELETE ON TABLES TO learnops_job;

-- Sao lưu: đọc mọi bảng và sequence để pg_dump chạy được, chỉ ghi thêm kết quả vào job_runs.
CREATE SCHEMA IF NOT EXISTS migrations;
GRANT USAGE ON SCHEMA public, bff, migrations TO learnops_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public, bff, migrations TO learnops_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, bff, migrations TO learnops_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public, bff, migrations GRANT SELECT ON TABLES TO learnops_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public, bff, migrations GRANT SELECT ON SEQUENCES TO learnops_backup;
DO $$
BEGIN
  IF to_regclass('public.job_runs') IS NOT NULL THEN
    GRANT INSERT ON public.job_runs TO learnops_backup;
  END IF;
END $$;

COMMIT;
