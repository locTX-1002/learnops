import "server-only";
import type { Pool } from "pg";
import type { TokenCipher } from "./token-cipher";

export const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export interface BffSessionRecord {
  id: string;
  apiSessionId: string;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  tokenVersion: number;
  createdAt: Date;
  lastSeenAt: Date;
}

export type SessionLookupResult =
  | { status: "ok"; session: BffSessionRecord }
  | { status: "missing" }
  | { status: "corrupted"; id: string };

export interface CreateSessionInput {
  id: string;
  cookieHash: Buffer;
  apiSessionId: string;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  now: Date;
}

export interface UpdateTokensInput {
  id: string;
  expectedTokenVersion: number;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  now: Date;
}

export interface BffSessionStore {
  createSession(input: CreateSessionInput): Promise<BffSessionRecord>;
  findByCookieHash(cookieHash: Buffer): Promise<SessionLookupResult>;
  findById(id: string): Promise<SessionLookupResult>;
  updateTokensIfVersionMatches(
    input: UpdateTokensInput,
  ): Promise<{ updated: boolean; tokenVersion?: number }>;
  touchLastSeenIfStale(id: string, now: Date): Promise<boolean>;
  deleteById(id: string): Promise<boolean>;
  deleteByCookieHash(cookieHash: Buffer): Promise<boolean>;
}

interface RawSessionRow {
  id: string;
  api_session_id: string;
  access_token_enc: Buffer;
  access_expires_at: Date;
  refresh_token_enc: Buffer;
  token_version: number;
  created_at: Date;
  last_seen_at: Date;
}

const SELECT_COLUMNS =
  "id, api_session_id, access_token_enc, access_expires_at, refresh_token_enc, token_version, created_at, last_seen_at";

function decodeRow(row: RawSessionRow | undefined, cipher: TokenCipher): SessionLookupResult {
  if (!row) {
    return { status: "missing" };
  }
  const accessToken = cipher.decrypt(row.id, "access", row.access_token_enc);
  const refreshToken = cipher.decrypt(row.id, "refresh", row.refresh_token_enc);
  if (accessToken === null || refreshToken === null) {
    return { status: "corrupted", id: row.id };
  }
  return {
    status: "ok",
    session: {
      id: row.id,
      apiSessionId: row.api_session_id,
      accessToken,
      accessExpiresAt: new Date(row.access_expires_at),
      refreshToken,
      tokenVersion: row.token_version,
      createdAt: new Date(row.created_at),
      lastSeenAt: new Date(row.last_seen_at),
    },
  };
}

export function createSessionStore(pool: Pool, cipher: TokenCipher): BffSessionStore {
  return {
    async createSession(input: CreateSessionInput): Promise<BffSessionRecord> {
      const accessEnc = cipher.encrypt(input.id, "access", input.accessToken);
      const refreshEnc = cipher.encrypt(input.id, "refresh", input.refreshToken);

      await pool.query(
        `INSERT INTO bff.sessions
          (id, cookie_hash, api_session_id, access_token_enc, access_expires_at, refresh_token_enc, token_version, created_at, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $7)`,
        [
          input.id,
          input.cookieHash,
          input.apiSessionId,
          accessEnc,
          input.accessExpiresAt,
          refreshEnc,
          input.now,
        ],
      );

      return {
        id: input.id,
        apiSessionId: input.apiSessionId,
        accessToken: input.accessToken,
        accessExpiresAt: new Date(input.accessExpiresAt),
        refreshToken: input.refreshToken,
        tokenVersion: 0,
        createdAt: new Date(input.now),
        lastSeenAt: new Date(input.now),
      };
    },

    async findByCookieHash(cookieHash: Buffer): Promise<SessionLookupResult> {
      const result = await pool.query<RawSessionRow>(
        `SELECT ${SELECT_COLUMNS} FROM bff.sessions WHERE cookie_hash = $1`,
        [cookieHash],
      );
      return decodeRow(result.rows[0], cipher);
    },

    async findById(id: string): Promise<SessionLookupResult> {
      const result = await pool.query<RawSessionRow>(
        `SELECT ${SELECT_COLUMNS} FROM bff.sessions WHERE id = $1`,
        [id],
      );
      return decodeRow(result.rows[0], cipher);
    },

    async updateTokensIfVersionMatches(
      input: UpdateTokensInput,
    ): Promise<{ updated: boolean; tokenVersion?: number }> {
      const accessEnc = cipher.encrypt(input.id, "access", input.accessToken);
      const refreshEnc = cipher.encrypt(input.id, "refresh", input.refreshToken);
      const staleBefore = new Date(input.now.getTime() - LAST_SEEN_UPDATE_INTERVAL_MS);

      // Ghi có điều kiện token_version (khóa lạc quan) để không ghi đè bản mới hơn.
      const result = await pool.query<{ token_version: number }>(
        `UPDATE bff.sessions
         SET access_token_enc = $3,
             access_expires_at = $4,
             refresh_token_enc = $5,
             token_version = token_version + 1,
             last_seen_at = CASE WHEN last_seen_at <= $6 THEN $7 ELSE last_seen_at END
         WHERE id = $1 AND token_version = $2
         RETURNING token_version`,
        [
          input.id,
          input.expectedTokenVersion,
          accessEnc,
          input.accessExpiresAt,
          refreshEnc,
          staleBefore,
          input.now,
        ],
      );

      if (result.rowCount === 0) {
        return { updated: false };
      }
      return { updated: true, tokenVersion: result.rows[0].token_version };
    },

    async touchLastSeenIfStale(id: string, now: Date): Promise<boolean> {
      // Chỉ ghi last_seen_at khi cách lần trước ít nhất 5 phút để giảm ghi DB (BR-17).
      const staleBefore = new Date(now.getTime() - LAST_SEEN_UPDATE_INTERVAL_MS);
      const result = await pool.query(
        `UPDATE bff.sessions
         SET last_seen_at = $2
         WHERE id = $1 AND last_seen_at <= $3`,
        [id, now, staleBefore],
      );
      return (result.rowCount ?? 0) > 0;
    },

    async deleteById(id: string): Promise<boolean> {
      const result = await pool.query("DELETE FROM bff.sessions WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async deleteByCookieHash(cookieHash: Buffer): Promise<boolean> {
      const result = await pool.query("DELETE FROM bff.sessions WHERE cookie_hash = $1", [
        cookieHash,
      ]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}
