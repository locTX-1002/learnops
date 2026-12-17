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
  INSERT INTO users (id, email, security_stamp, created_at, updated_at) VALUES (u, 'a@learnops.test', 's', now(), now());
  INSERT INTO notes (id, user_id, title, content_md, created_at, updated_at) VALUES (gen_random_uuid(), u, 'Ghi chú Docker', 'nội dung', now(), now());
  SELECT count(*) INTO n FROM notes WHERE search_vector @@ plainto_tsquery('simple', immutable_unaccent('ghi chu docker'));
  IF n <> 1 THEN RAISE EXCEPTION 'tìm không dấu sai: %', n; END IF;
  -- Thử FK ghép: mục học lệch chủ sở hữu phải bị từ chối
  DECLARE r uuid := gen_random_uuid(); w uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  BEGIN
    INSERT INTO users (id, email, security_stamp, created_at, updated_at) VALUES (u2, 'b@learnops.test', 's', now(), now());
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
