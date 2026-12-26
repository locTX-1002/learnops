-- Ảnh chụp cấu trúc bảng bff.sessions khớp migration 20261220171859_InitialSchema.cs:35-53.
-- Chỉ dùng cho test Node/Vitest; production chạy EF Core migration. BffSchemaSnapshotTests giữ hai bên khớp nhau.

CREATE SCHEMA IF NOT EXISTS bff;

CREATE TABLE bff.sessions (
    id uuid NOT NULL,
    cookie_hash bytea NOT NULL,
    api_session_id uuid NOT NULL,
    access_token_enc bytea NOT NULL,
    access_expires_at timestamp with time zone NOT NULL,
    refresh_token_enc bytea NOT NULL,
    token_version integer NOT NULL DEFAULT 0,
    created_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    CONSTRAINT pk_sessions PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_sessions_cookie_hash ON bff.sessions (cookie_hash);
CREATE INDEX ix_sessions_api_session_id ON bff.sessions (api_session_id);
