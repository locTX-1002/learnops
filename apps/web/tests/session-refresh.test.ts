import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { RefreshApiResult } from "@/server/api-client";
import type { BffLogger } from "@/server/logger";
import { generateSessionCookie, hashSessionCookie } from "@/server/session-cookie";
import {
  ensureFreshSession,
  getRefreshInFlightMap,
  resolveSessionByCookie,
} from "@/server/session-refresh";
import {
  createSessionStore,
  type BffSessionRecord,
  type BffSessionStore,
} from "@/server/session-store";
import { createTokenCipher } from "@/server/token-cipher";

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface LogEntry {
  level: "info" | "warn" | "error";
  event: string;
  fields: Record<string, unknown>;
}

function createMemoryLogger(): { logger: BffLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const push = (level: LogEntry["level"]) => (event: string, fields: Record<string, unknown> = {}) => {
    entries.push({ level, event, fields });
  };
  return {
    logger: { info: push("info"), warn: push("warn"), error: push("error") },
    entries,
  };
}

const BASE_TIME = new Date("2026-12-26T10:00:00.000Z");

describe("session-refresh (ADR-0003, TC-101, TC-140, TC-153)", () => {
  let pool: Pool;
  const cipherKey = randomBytes(32);
  const cipher = createTokenCipher(cipherKey);

  beforeAll(() => {
    pool = new Pool({ connectionString: inject("bffConnectionString") });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    getRefreshInFlightMap().clear();
    await pool.query("DELETE FROM bff.sessions");
  });

  async function seedSession(accessExpiresAt: Date): Promise<{
    rawCookie: string;
    session: BffSessionRecord;
    store: BffSessionStore;
  }> {
    const store = createSessionStore(pool, cipher);
    const rawCookie = generateSessionCookie();
    const session = await store.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(rawCookie),
      apiSessionId: randomUUID(),
      accessToken: "access-old-secret",
      accessExpiresAt,
      refreshToken: "rt_old_secret",
      now: BASE_TIME,
    });
    return { rawCookie, session, store };
  }

  it("bảng single-flight đặt cố định trên globalThis", () => {
    const map1 = getRefreshInFlightMap();
    const map2 = getRefreshInFlightMap();
    expect(map1).toBe(map2);
    expect(
      (globalThis as Record<symbol, unknown>)[Symbol.for("learnops.bff.sessionRefreshInFlight")],
    ).toBe(map1);
  });

  it("mốc biên access token hết hạn (exp - 1s, exp, exp + 1s)", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();
    let apiCalls = 0;

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        apiCalls += 1;
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: `access-v${apiCalls}`,
            accessTokenExpiresAt: new Date(exp.getTime() + 5 * 60_000),
            refreshToken: `rt_v${apiCalls}`,
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
          },
        };
      },
    };

    // exp - 1s: còn hạn, không gọi API.
    const before = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => new Date(exp.getTime() - 1_000),
      logger,
    });
    expect(before.status).toBe("ok");
    if (before.status === "ok") {
      expect(before.refreshed).toBe(false);
      expect(before.session.accessToken).toBe("access-old-secret");
    }
    expect(apiCalls).toBe(0);

    // Đúng mốc exp: hết hạn, gọi API đúng 1 lần.
    const exact = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => exp,
      logger,
    });
    expect(exact.status).toBe("ok");
    if (exact.status === "ok") {
      expect(exact.refreshed).toBe(true);
      expect(exact.session.tokenVersion).toBe(1);
    }
    expect(apiCalls).toBe(1);

    // exp + 1s sau khi đã làm mới: dùng bản chụp mới vẫn còn hạn -> 0 lần gọi thêm; bản mới hết hạn -> gọi lần 2.
    const { session: session2, store: store2 } = await seedSession(exp);
    const after = await ensureFreshSession(session2, {
      store: store2,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });
    expect(after.status).toBe("ok");
    expect(apiCalls).toBe(2);
  });

  it.each([2, 20])("TC-101 %i request cùng lúc chỉ gọi làm mới đúng 1 lần", async (concurrency) => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();

    const gate = createDeferred<RefreshApiResult>();
    const firstCallStarted = createDeferred<void>();
    let apiCalls = 0;

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        apiCalls += 1;
        firstCallStarted.resolve();
        return gate.promise;
      },
    };

    const requests = Array.from({ length: concurrency }, () =>
      ensureFreshSession(session, {
        store,
        apiClient,
        clock: () => new Date(exp.getTime() + 1_000),
        logger,
      }),
    );

    await firstCallStarted.promise;
    gate.resolve({
      status: "ok",
      tokens: {
        sessionId: session.apiSessionId,
        accessToken: "access-rotated-once",
        accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
        refreshToken: "rt_rotated_once",
        refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
      },
    });

    const results = await Promise.all(requests);
    expect(apiCalls).toBe(1);
    for (const result of results) {
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.session.accessToken).toBe("access-rotated-once");
        expect(result.session.tokenVersion).toBe(1);
      }
    }

    const dbRow = await store.findById(session.id);
    expect(dbRow.status).toBe("ok");
    if (dbRow.status === "ok") {
      expect(dbRow.session.tokenVersion).toBe(1);
    }
    expect(getRefreshInFlightMap().size).toBe(0);
  });

  it("request đến ngay sau khi lượt làm mới vừa ghi xong đọc lại DB, không gọi API", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();
    let apiCalls = 0;

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        apiCalls += 1;
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: "access-v1",
            accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
            refreshToken: "rt_v1",
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
          },
        };
      },
    };

    const first = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });
    expect(first.status).toBe("ok");
    expect(apiCalls).toBe(1);

    // Lượt 2 vẫn cầm bản chụp cũ (tokenVersion = 0) nhưng vào sau khi lượt 1 đã ghi DB.
    const second = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });
    expect(second.status).toBe("ok");
    if (second.status === "ok") {
      expect(second.session.accessToken).toBe("access-v1");
      expect(second.session.tokenVersion).toBe(1);
    }
    expect(apiCalls).toBe(1);
  });

  it("API từ chối token còn hạn: buộc làm mới một lần, bên cầm bản cũ dùng lại token vừa đổi", async () => {
    const now = BASE_TIME;
    const { session, store } = await seedSession(new Date(now.getTime() + 5 * 60_000));
    const { logger } = createMemoryLogger();
    let apiCalls = 0;
    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        apiCalls += 1;
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: `access-v${apiCalls}`,
            accessTokenExpiresAt: new Date(now.getTime() + 5 * 60_000),
            refreshToken: `rt_v${apiCalls}`,
            refreshTokenExpiresAt: new Date(now.getTime() + 7 * 86_400_000),
          },
        };
      },
    };
    const deps = { store, apiClient, clock: () => now, logger };

    const first = await ensureFreshSession(session, deps, { forceRefresh: true });
    const second = await ensureFreshSession(session, deps, { forceRefresh: true });

    expect(first).toMatchObject({ status: "ok", refreshed: true });
    expect(second).toMatchObject({
      status: "ok",
      refreshed: false,
      session: { accessToken: "access-v1", tokenVersion: 1 },
    });
    expect(apiCalls).toBe(1);
  });

  it("chỉ xóa mục single-flight sau khi đã ghi token mới vào DB", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store: baseStore } = await seedSession(exp);
    const { logger } = createMemoryLogger();

    const beforeDbWrite = createDeferred<void>();
    const allowDbWrite = createDeferred<void>();
    let apiCalls = 0;

    const wrappedStore: BffSessionStore = {
      ...baseStore,
      async updateTokensIfVersionMatches(input) {
        beforeDbWrite.resolve();
        await allowDbWrite.promise;
        return baseStore.updateTokensIfVersionMatches(input);
      },
    };

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        apiCalls += 1;
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: "access-after-write",
            accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
            refreshToken: "rt_after_write",
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
          },
        };
      },
    };

    const firstPromise = ensureFreshSession(session, {
      store: wrappedStore,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });

    await beforeDbWrite.promise;
    // Lúc này API đã trả 200 nhưng DB chưa ghi xong; mục single-flight phải còn trong map.
    expect(getRefreshInFlightMap().has(session.id)).toBe(true);

    const secondPromise = ensureFreshSession(session, {
      store: baseStore,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });

    allowDbWrite.resolve();
    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(apiCalls).toBe(1);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    expect(getRefreshInFlightMap().size).toBe(0);
  });

  it.each(["expired", "reused"] as const)(
    "làm mới lỗi 401 %s thì xóa dòng, mọi bên chờ nhận cùng kết quả và log đúng khi reused",
    async (reason) => {
      const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
      const { rawCookie, session, store } = await seedSession(exp);
      const { logger, entries } = createMemoryLogger();
      const gate = createDeferred<RefreshApiResult>();
      const started = createDeferred<void>();

      const apiClient = {
        async refreshTokens(): Promise<RefreshApiResult> {
          started.resolve();
          return gate.promise;
        },
      };

      const p1 = ensureFreshSession(
        session,
        { store, apiClient, clock: () => new Date(exp.getTime() + 1_000), logger },
        { clientIp: "203.0.113.55" },
      );
      const p2 = ensureFreshSession(
        session,
        { store, apiClient, clock: () => new Date(exp.getTime() + 1_000), logger },
        { clientIp: "203.0.113.55" },
      );

      await started.promise;
      gate.resolve({ status: "unauthorized", reason });

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toEqual({ status: "expired", reason });
      expect(r2).toEqual({ status: "expired", reason });
      expect(await store.findById(session.id)).toEqual({ status: "missing" });
      expect(getRefreshInFlightMap().size).toBe(0);

      const serializedLogs = JSON.stringify(entries);
      if (reason === "reused") {
        expect(entries.filter((e) => e.event === "bff_refresh_reused")).toHaveLength(1);
      }
      expect(serializedLogs).not.toContain(rawCookie);
      expect(serializedLogs).not.toContain("access-old-secret");
      expect(serializedLogs).not.toContain("rt_old_secret");
      expect(serializedLogs).not.toContain("203.0.113.55");
    },
  );

  it.each([
    { cause: "network" as const },
    { cause: "timeout" as const },
    { cause: "http_error" as const, httpStatus: 500 },
  ])(
    "TC-153 lỗi tạm thời $cause giữ nguyên dòng, ghi log và lượt sau thử lại thành công",
    async (failure) => {
      const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
      const { rawCookie, session, store } = await seedSession(exp);
      const { logger, entries } = createMemoryLogger();
      let attempt = 0;

      const apiClient = {
        async refreshTokens(): Promise<RefreshApiResult> {
          attempt += 1;
          if (attempt === 1) {
            return { status: "temporary_error", ...failure };
          }
          return {
            status: "ok",
            tokens: {
              sessionId: session.apiSessionId,
              accessToken: "access-recovered",
              accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
              refreshToken: "rt_recovered",
              refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
            },
          };
        },
      };

      const [r1, r2] = await Promise.all([
        ensureFreshSession(
          session,
          { store, apiClient, clock: () => new Date(exp.getTime() + 1_000), logger },
          { clientIp: "198.51.100.77" },
        ),
        ensureFreshSession(
          session,
          { store, apiClient, clock: () => new Date(exp.getTime() + 1_000), logger },
          { clientIp: "198.51.100.77" },
        ),
      ]);

      expect(r1).toEqual({ status: "temporary_error", ...failure });
      expect(r2).toEqual({ status: "temporary_error", ...failure });
      expect(getRefreshInFlightMap().size).toBe(0);

      // Dòng phải còn nguyên trong DB để lượt sau thử lại.
      const intact = await store.findById(session.id);
      expect(intact.status).toBe("ok");
      if (intact.status === "ok") {
        expect(intact.session.tokenVersion).toBe(0);
      }

      const transientLogs = entries.filter((e) => e.event === "bff_refresh_transient_error");
      expect(transientLogs).toHaveLength(1);
      const serializedLogs = JSON.stringify(entries);
      expect(serializedLogs).not.toContain(rawCookie);
      expect(serializedLogs).not.toContain("access-old-secret");
      expect(serializedLogs).not.toContain("rt_old_secret");
      expect(serializedLogs).not.toContain("198.51.100.77");

      const retry = await ensureFreshSession(session, {
        store,
        apiClient,
        clock: () => new Date(exp.getTime() + 2_000),
        logger,
      });
      expect(retry.status).toBe("ok");
      if (retry.status === "ok") {
        expect(retry.session.accessToken).toBe("access-recovered");
      }
    },
  );

  it("token_version đổi giữa chừng thì bỏ token mới từ API và dùng token đang có trong DB", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        // Giả lập bản khác đã cập nhật phiên trước khi ta kịp ghi DB.
        await store.updateTokensIfVersionMatches({
          id: session.id,
          expectedTokenVersion: 0,
          accessToken: "access-winner-in-db",
          accessExpiresAt: new Date(exp.getTime() + 12 * 60_000),
          refreshToken: "rt_winner_in_db",
          now: new Date(exp.getTime() + 1_000),
        });
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: "access-discarded",
            accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
            refreshToken: "rt_discarded",
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
          },
        };
      },
    };

    const result = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.session.accessToken).toBe("access-winner-in-db");
      expect(result.session.tokenVersion).toBe(1);
    }
  });

  it("dòng bị xóa giữa chừng trong lúc gọi API thì coi như hết phiên", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();

    const apiClient = {
      async refreshTokens(): Promise<RefreshApiResult> {
        await store.deleteById(session.id);
        return {
          status: "ok",
          tokens: {
            sessionId: session.apiSessionId,
            accessToken: "access-discarded",
            accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
            refreshToken: "rt_discarded",
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
          },
        };
      },
    };

    const result = await ensureFreshSession(session, {
      store,
      apiClient,
      clock: () => new Date(exp.getTime() + 1_000),
      logger,
    });

    expect(result).toEqual({ status: "expired", reason: "not_found" });
  });

  it("TC-140a không giữ kết nối hay transaction DB trong lúc gọi API (pool 1 kết nối vẫn chạy truy vấn khác)", async () => {
    const singlePool = new Pool({ connectionString: inject("bffConnectionString"), max: 1 });
    const ownerPool = new Pool({ connectionString: inject("ownerConnectionString"), max: 1 });
    try {
      const store = createSessionStore(singlePool, cipher);
      const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
      const session = await store.createSession({
        id: randomUUID(),
        cookieHash: hashSessionCookie(generateSessionCookie()),
        apiSessionId: randomUUID(),
        accessToken: "access-old",
        accessExpiresAt: exp,
        refreshToken: "rt_old",
        now: BASE_TIME,
      });

      const apiStarted = createDeferred<void>();
      const apiRelease = createDeferred<RefreshApiResult>();
      const { logger } = createMemoryLogger();

      const refreshPromise = ensureFreshSession(session, {
        store,
        apiClient: {
          async refreshTokens() {
            apiStarted.resolve();
            return apiRelease.promise;
          },
        },
        clock: () => new Date(exp.getTime() + 1_000),
        logger,
      });

      await apiStarted.promise;

      // Pool chỉ có đúng 1 kết nối: nếu lượt làm mới đang giữ kết nối thì truy vấn này sẽ treo tới timeout.
      const ping = await singlePool.query<{ ok: number }>("SELECT 1 AS ok");
      expect(ping.rows[0].ok).toBe(1);

      const idleInTx = await ownerPool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM pg_stat_activity WHERE usename = 'learnops_bff' AND state = 'idle in transaction'",
      );
      expect(Number(idleInTx.rows[0].count)).toBe(0);

      apiRelease.resolve({
        status: "ok",
        tokens: {
          sessionId: session.apiSessionId,
          accessToken: "access-new",
          accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000),
          refreshToken: "rt_new",
          refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000),
        },
      });
      const result = await refreshPromise;
      expect(result.status).toBe("ok");
    } finally {
      await singlePool.end();
      await ownerPool.end();
    }
  });

  it("resolveSessionByCookie gặp bản mã hỏng thì coi như hết phiên, không gọi API", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);
    const { rawCookie, session, store } = await seedSession(exp);
    const { logger } = createMemoryLogger();
    let apiCalls = 0;

    await pool.query("UPDATE bff.sessions SET access_token_enc = '\\x010203' WHERE id = $1", [
      session.id,
    ]);

    const result = await resolveSessionByCookie(rawCookie, {
      store,
      apiClient: {
        async refreshTokens() {
          apiCalls += 1;
          return { status: "temporary_error", cause: "network" };
        },
      },
      clock: () => BASE_TIME,
      logger,
    });

    expect(result).toEqual({ status: "expired", reason: "corrupted" });
    expect(apiCalls).toBe(0);
  });
});
