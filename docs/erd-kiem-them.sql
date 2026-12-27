-- SQL bổ sung mà DBML không diễn tả được; kiem-erd.mjs chạy file này sau schema để chứng minh nó chạy được.
CREATE FUNCTION immutable_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

ALTER TABLE notes DROP COLUMN search_vector;
ALTER TABLE notes ADD COLUMN search_vector tsvector GENERATED ALWAYS AS
  (to_tsvector('simple', immutable_unaccent(coalesce(title, '') || ' ' || content_md))) STORED;

ALTER TABLE error_logs DROP COLUMN search_vector;
ALTER TABLE error_logs ADD COLUMN search_vector tsvector GENERATED ALWAYS AS
  (to_tsvector('simple', immutable_unaccent(symptom || ' ' || coalesce(root_cause_md, '') || ' ' || coalesce(fix_md, '')))) STORED;
CREATE INDEX ON notes USING gin (search_vector);
CREATE INDEX ON error_logs USING gin (search_vector);

-- Thử nhanh: tìm "ghi chu" ra "ghi chú" (BR-25)
DO $$
DECLARE u uuid := gen_random_uuid(); n int;
BEGIN
  INSERT INTO users (id, email, display_name, email_verified_at, security_stamp, created_at, updated_at) VALUES (u, 'a@learnops.test', 'a', now(), 's', now(), now());
  INSERT INTO notes (id, user_id, title, content_md, created_at, updated_at) VALUES (gen_random_uuid(), u, 'Ghi chú Docker', 'nội dung', now(), now());
  SELECT count(*) INTO n FROM notes WHERE search_vector @@ plainto_tsquery('simple', immutable_unaccent('ghi chu docker'));
  IF n <> 1 THEN RAISE EXCEPTION 'tìm không dấu sai: %', n; END IF;
  -- Thử FK ghép: mục học lệch chủ sở hữu phải bị từ chối
  DECLARE r uuid := gen_random_uuid(); w uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  BEGIN
    INSERT INTO users (id, email, display_name, email_verified_at, security_stamp, created_at, updated_at) VALUES (u2, 'b@learnops.test', 'b', now(), 's', now(), now());
    INSERT INTO roadmaps (id, user_id, title, created_at, updated_at) VALUES (r, u, 'L', now(), now());
    INSERT INTO weeks (id, roadmap_id, user_id, position, created_at, updated_at) VALUES (w, r, u, 1, now(), now());
    BEGIN
      INSERT INTO items (id, week_id, roadmap_id, user_id, position, title, created_at, updated_at) VALUES (gen_random_uuid(), w, r, u2, 1, 'x', now(), now());
      RAISE EXCEPTION 'FK ghép không chặn mục lệch chủ';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    -- Thử CASCADE: xóa cứng tài khoản A xóa sạch dữ liệu của A
    DELETE FROM users WHERE id = u;
    IF EXISTS (SELECT 1 FROM roadmaps WHERE user_id = u) OR EXISTS (SELECT 1 FROM notes WHERE user_id = u) OR EXISTS (SELECT 1 FROM weeks WHERE user_id = u)
      THEN RAISE EXCEPTION 'cascade xóa tài khoản sót dữ liệu'; END IF;
  END;
END $$;

-- Vòng 14: partial index cho job dọn (DBML không viết được WHERE)
CREATE INDEX signup_requests_expires_ix ON signup_requests (expires_at);                          -- BR-36: dọn yêu cầu đăng ký hết hạn
ALTER TABLE job_runs ADD CONSTRAINT job_runs_job_ck CHECK (job IN ('cleanup', 'backup'));
ALTER TABLE job_runs ADD CONSTRAINT job_runs_time_ck CHECK (finished_at >= started_at);
ALTER TABLE job_runs ADD CONSTRAINT job_runs_failed_steps_ck CHECK (succeeded = (failed_steps IS NULL)); -- lỗi thì phải nêu bước
CREATE INDEX email_outbox_sent_ix ON email_outbox (sent_at) WHERE status = 'sent';               -- BR-29 đếm hạn mức ngày
CREATE INDEX email_outbox_done_ix ON email_outbox (created_at) WHERE status IN ('sent', 'failed', 'expired'); -- BR-36 dọn sau 32 ngày
CREATE INDEX email_outbox_pending_ix ON email_outbox (expires_at) WHERE status IN ('queued', 'deferred', 'sending'); -- đánh dấu expired
CREATE INDEX one_time_tokens_expires_ix ON one_time_tokens (expires_at);                          -- BR-36
CREATE INDEX sessions_revoked_ix ON sessions (revoked_at) WHERE revoked_at IS NOT NULL;          -- BR-36
CREATE INDEX items_moved_ix ON items (updated_at) WHERE moved_batch_id IS NOT NULL;              -- xóa trắng cột hoàn tác quá hạn
CREATE INDEX notes_unlinked_ix ON notes (unlinked_at) WHERE unlinked_batch_id IS NOT NULL;       -- vòng 20: xóa trắng liên kết chờ hoàn tác
CREATE INDEX error_logs_unlinked_ix ON error_logs (unlinked_at) WHERE unlinked_batch_id IS NOT NULL;
CREATE INDEX notes_trash_ix ON notes (deleted_at) WHERE deleted_at IS NOT NULL;                  -- xóa cứng thùng rác quá 30 ngày
CREATE INDEX error_logs_trash_ix ON error_logs (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX items_trash_ix ON items (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX roadmaps_trash_ix ON roadmaps (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX weeks_trash_ix ON weeks (deleted_at) WHERE deleted_at IS NOT NULL;

-- Vòng 14: FK hoàn tác: xóa cứng tuần cũ chỉ xóa trắng prev_week_id, giữ mục; moved_batch_id thừa do job dọn, hoàn tác chỉ chạy khi prev_week_id còn (PostgreSQL 15+: SET NULL theo danh sách cột)
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint WHERE conrelid = 'items'::regclass AND contype = 'f'
    AND conkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = 'items'::regclass AND attname = 'prev_week_id');
  EXECUTE format('ALTER TABLE items DROP CONSTRAINT %I', c);
END $$;
ALTER TABLE items ADD CONSTRAINT items_prev_week_fk FOREIGN KEY (prev_week_id, roadmap_id, user_id)
  REFERENCES weeks (id, roadmap_id, user_id) ON DELETE SET NULL (prev_week_id);

-- Vòng 14: FK ghép của bảng con ghi chú chặn lệch chủ; prev_week_id phải cùng lộ trình
DO $$
DECLARE a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n uuid := gen_random_uuid();
        r uuid := gen_random_uuid(); w1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); w2 uuid := gen_random_uuid();
BEGIN
  INSERT INTO users (id, email, display_name, email_verified_at, security_stamp, created_at, updated_at) VALUES (a, 'c@learnops.test', 'c', now(), 's', now(), now()), (b, 'd@learnops.test', 'd', now(), 's', now(), now());
  INSERT INTO notes (id, user_id, title, content_md, created_at, updated_at) VALUES (n, a, 'N', 'x', now(), now());
  BEGIN
    INSERT INTO attachments (id, user_id, note_id, kind, storage_key, original_name, content_type, size_bytes, sha256, created_at)
      VALUES (gen_random_uuid(), b, n, 'image', 'k', 'f.png', 'image/png', 1, '\x00', now());
    RAISE EXCEPTION 'FK ghép attachments không chặn lệch chủ';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO ai_question_sets (id, user_id, note_id, note_row_version, provider, model, prompt_version, language, input_tokens, output_tokens, created_at)
      VALUES (gen_random_uuid(), b, n, 0, 'p', 'm', 'v1', 'vi', 1, 1, now());
    RAISE EXCEPTION 'FK ghép ai_question_sets không chặn lệch chủ';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  INSERT INTO roadmaps (id, user_id, title, created_at, updated_at) VALUES (r, a, 'L1', now(), now()), (r2, a, 'L2', now(), now());
  INSERT INTO weeks (id, roadmap_id, user_id, position, created_at, updated_at) VALUES (w1, r, a, 1, now(), now()), (w2, r2, a, 1, now(), now());
  BEGIN
    INSERT INTO items (id, week_id, roadmap_id, user_id, position, title, prev_week_id, moved_batch_id, created_at, updated_at)
      VALUES (gen_random_uuid(), w1, r, a, 1, 'x', w2, gen_random_uuid(), now(), now());
    RAISE EXCEPTION 'prev_week_id trỏ sang tuần của lộ trình khác mà không bị chặn';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  DECLARE it uuid := gen_random_uuid(); w3 uuid := gen_random_uuid();
  BEGIN
    INSERT INTO weeks (id, roadmap_id, user_id, position, created_at, updated_at) VALUES (w3, r, a, 2, now(), now());
    INSERT INTO items (id, week_id, roadmap_id, user_id, position, title, prev_week_id, moved_batch_id, created_at, updated_at)
      VALUES (it, w1, r, a, 1, 'y', w3, gen_random_uuid(), now(), now());
    DELETE FROM weeks WHERE id = w3;
    IF NOT EXISTS (SELECT 1 FROM items WHERE id = it AND prev_week_id IS NULL AND roadmap_id = r)
      THEN RAISE EXCEPTION 'xóa cứng tuần cũ không xóa trắng prev_week_id'; END IF;
  END;
  -- Vòng 20: xóa cứng mục cũ chỉ xóa trắng prev_item_id, giữ ghi chú/lỗi; unlinked_batch_id thừa do job dọn
  DECLARE it2 uuid := gen_random_uuid(); n2 uuid := gen_random_uuid(); e2 uuid := gen_random_uuid();
  BEGIN
    INSERT INTO items (id, week_id, roadmap_id, user_id, position, title, created_at, updated_at) VALUES (it2, w1, r, a, 2, 'z', now(), now());
    INSERT INTO notes (id, user_id, prev_item_id, unlinked_batch_id, unlinked_at, created_at, updated_at) VALUES (n2, a, it2, gen_random_uuid(), now(), now(), now());
    INSERT INTO error_logs (id, user_id, symptom, prev_item_id, unlinked_batch_id, unlinked_at, created_at, updated_at) VALUES (e2, a, 's', it2, gen_random_uuid(), now(), now(), now());
    DELETE FROM items WHERE id = it2;
    IF NOT EXISTS (SELECT 1 FROM notes WHERE id = n2 AND prev_item_id IS NULL) OR NOT EXISTS (SELECT 1 FROM error_logs WHERE id = e2 AND prev_item_id IS NULL)
      THEN RAISE EXCEPTION 'xóa cứng mục cũ không xóa trắng prev_item_id'; END IF;
  END;
  DELETE FROM users WHERE id IN (a, b);
END $$;

-- Bản 0.16: job_runs từ chối dòng vô lý, nhận dòng đúng (NFR-10)
DO $$
DECLARE ok boolean;
  bad text[] := ARRAY[
    $q$'other', now(), now(), true, null$q$,
    $q$'cleanup', now(), now() - interval '1 second', true, null$q$,
    $q$'cleanup', now(), now(), false, null$q$,
    $q$'cleanup', now(), now(), true, 'emails'$q$];
  v text;
BEGIN
  FOREACH v IN ARRAY bad LOOP
    ok := false;
    BEGIN
      EXECUTE 'INSERT INTO job_runs (id, job, started_at, finished_at, succeeded, failed_steps) VALUES (gen_random_uuid(), ' || v || ')';
    EXCEPTION WHEN check_violation THEN ok := true;
    END;
    IF NOT ok THEN RAISE EXCEPTION 'job_runs nhận dòng sai: %', v; END IF;
  END LOOP;
  INSERT INTO job_runs (id, job, started_at, finished_at, succeeded, failed_steps)
    VALUES (gen_random_uuid(), 'cleanup', now(), now(), true, null), (gen_random_uuid(), 'backup', now(), now(), false, 'upload');
  DELETE FROM job_runs;
END $$;
