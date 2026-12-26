import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { generateSessionCookie, hashSessionCookie } from "@/server/session-cookie";
import {
  createSessionStore,
  LAST_SEEN_UPDATE_INTERVAL_MS,
} from "@/server/session-store";
import { createTokenCipher } from "@/server/token-cipher";

const BASE_TIME = new Date("2026-12-26T10:00:00.000Z");

describe("session-store (Postgres thật với learnops_bff)", () => {
  let pool: Pool;
  const key = randomBytes(32);
  const cipher = createTokenCipher(key);

  beforeAll(() => {
    pool = new Pool({ connectionString: inject("bffConnectionString") });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM bff.sessions");
  });

  it("learnops_bff đủ quyền trên bff.sessions và bị chặn ở public / CREATE TABLE", async () => {
    const store = createSessionStore(pool, cipher);
    const id = randomUUID();
    const rawCookie = generateSessionCookie();
    const cookieHash = hashSessionCookie(rawCookie);

    await store.createSession({
      id,
      cookieHash,
      apiSessionId: randomUUID(),
      accessToken: "access-plain",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_plain",
      now: BASE_TIME,
    });

    const loaded = await store.findByCookieHash(cookieHash);
    expect(loaded.status).toBe("ok");

    const updated = await store.updateTokensIfVersionMatches({
      id,
      expectedTokenVersion: 0,
      accessToken: "access-next",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 10 * 60_000),
      refreshToken: "rt_next",
      now: new Date(BASE_TIME.getTime() + 60_000),
    });
    expect(updated).toEqual({ updated: true, tokenVersion: 1 });

    expect(await store.deleteById(id)).toBe(true);
    await expect(pool.query("SELECT count(*) FROM public.users")).rejects.toThrow();
    await expect(pool.query("CREATE TABLE bff.hack (id int)")).rejects.toThrow();
  });

  it("TC-55 DB không lưu cookie gốc hay token rõ trong bff.sessions", async () => {
    const store = createSessionStore(pool, cipher);
    const rawCookie = generateSessionCookie();
    const accessToken = "eyJhbGciOiJFUzI1NiJ9.plaintext_access_marker";
    const refreshToken = "rt_plaintext_refresh_marker_999";

    const created = await store.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(rawCookie),
      apiSessionId: randomUUID(),
      accessToken,
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken,
      now: BASE_TIME,
    });

    const rawRow = await pool.query<{
      cookie_hash: Buffer;
      access_token_enc: Buffer;
      refresh_token_enc: Buffer;
    }>(
      "SELECT cookie_hash, access_token_enc, refresh_token_enc FROM bff.sessions WHERE id = $1",
      [created.id],
    );
    const row = rawRow.rows[0];
    expect(row.cookie_hash.toString("utf8")).not.toContain(rawCookie);
    expect(row.access_token_enc.toString("utf8")).not.toContain(accessToken);
    expect(row.refresh_token_enc.toString("utf8")).not.toContain(refreshToken);
  });

  it("sửa 1 bit bản mã, tráo access/refresh, tráo giữa hai phiên hoặc sai khóa đều trả corrupted", async () => {
    const store = createSessionStore(pool, cipher);
    const cookieA = generateSessionCookie();
    const hashA = hashSessionCookie(cookieA);
    const sessionA = await store.createSession({
      id: randomUUID(),
      cookieHash: hashA,
      apiSessionId: randomUUID(),
      accessToken: "access-a",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_a",
      now: BASE_TIME,
    });
    const sessionB = await store.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(generateSessionCookie()),
      apiSessionId: randomUUID(),
      accessToken: "access-b",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_b",
      now: BASE_TIME,
    });

    // Sai khóa.
    const wrongKeyStore = createSessionStore(pool, createTokenCipher(randomBytes(32)));
    expect(await wrongKeyStore.findByCookieHash(hashA)).toEqual({
      status: "corrupted",
      id: sessionA.id,
    });

    // Tráo giữa hai phiên.
    const origRowA = await pool.query<{ access_token_enc: Buffer; refresh_token_enc: Buffer }>(
      "SELECT access_token_enc, refresh_token_enc FROM bff.sessions WHERE id = $1",
      [sessionA.id],
    );
    const origAccessA = origRowA.rows[0].access_token_enc;
    const origRefreshA = origRowA.rows[0].refresh_token_enc;

    await pool.query(
      "UPDATE bff.sessions SET access_token_enc = (SELECT access_token_enc FROM bff.sessions WHERE id = $2) WHERE id = $1",
      [sessionA.id, sessionB.id],
    );
    expect(await store.findByCookieHash(hashA)).toEqual({ status: "corrupted", id: sessionA.id });

    // Tráo access với refresh trong cùng phiên.
    await pool.query(
      "UPDATE bff.sessions SET access_token_enc = $2, refresh_token_enc = $3 WHERE id = $1",
      [sessionA.id, origRefreshA, origAccessA],
    );
    expect(await store.findByCookieHash(hashA)).toEqual({ status: "corrupted", id: sessionA.id });

    // Sửa 1 bit bản mã access.
    const flipped = Buffer.from(origAccessA);
    flipped[flipped.length - 1] ^= 0x01;
    await pool.query(
      "UPDATE bff.sessions SET access_token_enc = $2, refresh_token_enc = $3 WHERE id = $1",
      [sessionA.id, flipped, origRefreshA],
    );
    expect(await store.findByCookieHash(hashA)).toEqual({ status: "corrupted", id: sessionA.id });
  });

  it("updateTokensIfVersionMatches kiểm điều kiện token_version", async () => {
    const store = createSessionStore(pool, cipher);
    const session = await store.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(generateSessionCookie()),
      apiSessionId: randomUUID(),
      accessToken: "access-v0",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_v0",
      now: BASE_TIME,
    });

    const stale = await store.updateTokensIfVersionMatches({
      id: session.id,
      expectedTokenVersion: 99,
      accessToken: "access-bad",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 10 * 60_000),
      refreshToken: "rt_bad",
      now: new Date(BASE_TIME.getTime() + 60_000),
    });
    expect(stale).toEqual({ updated: false });

    const stillV0 = await store.findById(session.id);
    expect(stillV0.status).toBe("ok");
    if (stillV0.status === "ok") {
      expect(stillV0.session.tokenVersion).toBe(0);
      expect(stillV0.session.accessToken).toBe("access-v0");
    }
  });

  it("mốc biên last_seen_at 5 phút (4p59s, đúng 5p00s, 5p01s)", async () => {
    const store = createSessionStore(pool, cipher);
    const cookieHash = hashSessionCookie(generateSessionCookie());
    const session = await store.createSession({
      id: randomUUID(),
      cookieHash,
      apiSessionId: randomUUID(),
      accessToken: "access-v0",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_v0",
      now: BASE_TIME,
    });

    const before = new Date(BASE_TIME.getTime() + LAST_SEEN_UPDATE_INTERVAL_MS - 1_000);
    expect(await store.touchLastSeenIfStale(session.id, before)).toBe(false);
    expect((await store.findById(session.id)) as { session: { lastSeenAt: Date } }).toMatchObject({
      session: { lastSeenAt: BASE_TIME },
    });

    const exact = new Date(BASE_TIME.getTime() + LAST_SEEN_UPDATE_INTERVAL_MS);
    expect(await store.touchLastSeenIfStale(session.id, exact)).toBe(true);
    expect((await store.findById(session.id)) as { session: { lastSeenAt: Date } }).toMatchObject({
      session: { lastSeenAt: exact },
    });

    // Kiểm tra thêm nhánh cập nhật token: 4p59s giữ nguyên, 5p01s cập nhật.
    const beforeRefresh = new Date(exact.getTime() + LAST_SEEN_UPDATE_INTERVAL_MS - 1_000);
    await store.updateTokensIfVersionMatches({
      id: session.id,
      expectedTokenVersion: 0,
      accessToken: "access-v1",
      accessExpiresAt: new Date(beforeRefresh.getTime() + 5 * 60_000),
      refreshToken: "rt_v1",
      now: beforeRefresh,
    });
    expect((await store.findById(session.id)) as { session: { lastSeenAt: Date } }).toMatchObject({
      session: { lastSeenAt: exact },
    });

    const afterRefresh = new Date(exact.getTime() + LAST_SEEN_UPDATE_INTERVAL_MS + 1_000);
    await store.updateTokensIfVersionMatches({
      id: session.id,
      expectedTokenVersion: 1,
      accessToken: "access-v2",
      accessExpiresAt: new Date(afterRefresh.getTime() + 5 * 60_000),
      refreshToken: "rt_v2",
      now: afterRefresh,
    });
    expect((await store.findById(session.id)) as { session: { lastSeenAt: Date } }).toMatchObject({
      session: { lastSeenAt: afterRefresh },
    });
  });

  it("deleteByCookieHash chỉ xóa đúng phiên đích", async () => {
    const store = createSessionStore(pool, cipher);
    const hash1 = hashSessionCookie(generateSessionCookie());
    const hash2 = hashSessionCookie(generateSessionCookie());
    await store.createSession({
      id: randomUUID(),
      cookieHash: hash1,
      apiSessionId: randomUUID(),
      accessToken: "a1",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_1",
      now: BASE_TIME,
    });
    await store.createSession({
      id: randomUUID(),
      cookieHash: hash2,
      apiSessionId: randomUUID(),
      accessToken: "a2",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 5 * 60_000),
      refreshToken: "rt_2",
      now: BASE_TIME,
    });

    expect(await store.deleteByCookieHash(hash1)).toBe(true);
    expect(await store.findByCookieHash(hash1)).toEqual({ status: "missing" });
    expect((await store.findByCookieHash(hash2)).status).toBe("ok");
  });
});
