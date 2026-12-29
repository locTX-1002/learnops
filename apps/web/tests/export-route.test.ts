import { describe, expect, it, vi } from "vitest";
import { forwardDataExport } from "@/server/export-route";
import type { BffRuntime } from "@/server/bff-runtime";
import { generateSessionCookie, SESSION_COOKIE_NAME } from "@/server/session-cookie";

const VALID_COOKIE = generateSessionCookie();

function createFakeRuntime(): BffRuntime {
  return {
    config: {
      bffDatabaseUrl: "postgres://fake",
      sessionKey: new Uint8Array(32),
      internalApiKey: "k".repeat(40),
      apiBaseUrl: "http://api.test",
      appOrigin: "https://learnops.test",
      trustedProxyHops: 1,
      apiTimeoutMs: 2_000,
    },
    store: {
      findByCookieHash: vi.fn(),
      findById: vi.fn(),
      updateTokensIfVersionMatches: vi.fn(),
      touchLastSeenIfStale: vi.fn().mockResolvedValue(false),
      deleteById: vi.fn().mockResolvedValue(true),
      deleteByCookieHash: vi.fn().mockResolvedValue(true),
      createSession: vi.fn(),
    },
    apiClient: {
      fetch: vi.fn(),
      fetchText: vi.fn(),
      refreshTokens: vi.fn(),
    },
    clock: () => new Date("2026-12-28T03:00:00Z"),
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
  } as unknown as BffRuntime;
}

function validSession() {
  return {
    id: "s1",
    apiSessionId: "a1",
    accessToken: "tok-1",
    accessExpiresAt: new Date("2026-12-28T04:00:00Z"),
    refreshToken: "rt-1",
    tokenVersion: 1,
    createdAt: new Date("2026-12-28T00:00:00Z"),
    lastSeenAt: new Date("2026-12-28T03:00:00Z"),
  };
}

function exportReq() {
  return new Request("https://learnops.test/bff/me/export", {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${VALID_COOKIE}` },
  });
}

describe("forwardDataExport", () => {
  it("returns 401 when session cookie is missing", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const runtime = createFakeRuntime();
    const res = await forwardDataExport(new Request("https://learnops.test/bff/me/export"), runtime, fetchSpy);
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns 401 when session does not exist in store", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "missing" });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a cross-site navigation before spending the daily export", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const request = exportReq();
    request.headers.set("sec-fetch-site", "cross-site");
    const res = await forwardDataExport(request, createFakeRuntime(), fetchSpy);
    expect(res.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not cut off a slow download once the API has answered", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | null | undefined;
      const fetchSpy = vi.fn<typeof fetch>(async (_url, init) => {
        signal = init?.signal;
        return new Response(new Uint8Array([80, 75]), { status: 200, headers: { "content-type": "application/zip" } });
      });
      const runtime = createFakeRuntime();
      vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
      const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(res.status).toBe(200);
      expect(signal?.aborted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("streams zip archive with content-disposition when upstream returns 200", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          "content-type": "application/zip",
          "content-disposition": 'attachment; filename="learnops-export-2026-12-28.zip"',
        },
      }),
    );
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toContain("learnops-export-2026-12-28.zip");
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual([80, 75, 3, 4]);
  });

  it("retries once after refreshing session on 401 unauthenticated", async () => {
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: "unauthenticated" }), {
          status: 401,
          headers: { "content-type": "application/problem+json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([80, 75]), {
          status: 200,
          headers: { "content-type": "application/zip" },
        }),
      );
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    vi.mocked(runtime.store.findById).mockResolvedValue({ status: "ok", session: validSession() });
    vi.mocked(runtime.apiClient.refreshTokens).mockResolvedValue({
      status: "ok",
      tokens: {
        sessionId: "a1",
        accessToken: "tok-2",
        accessTokenExpiresAt: new Date("2026-12-28T04:15:00Z"),
        refreshToken: "rt-2",
        refreshTokenExpiresAt: new Date("2027-01-28T03:00:00Z"),
      },
    });
    vi.mocked(runtime.store.updateTokensIfVersionMatches).mockResolvedValue({ updated: true, tokenVersion: 2 });

    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("returns 401 when retry after refresh is still unauthenticated", async () => {
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: "unauthenticated" }), {
          status: 401,
          headers: { "content-type": "application/problem+json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: "unauthenticated" }), {
          status: 401,
          headers: { "content-type": "application/problem+json" },
        }),
      );
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    vi.mocked(runtime.store.findById).mockResolvedValue({ status: "ok", session: validSession() });
    vi.mocked(runtime.apiClient.refreshTokens).mockResolvedValue({
      status: "ok",
      tokens: {
        sessionId: "a1",
        accessToken: "tok-2",
        accessTokenExpiresAt: new Date("2026-12-28T04:15:00Z"),
        refreshToken: "rt-2",
        refreshTokenExpiresAt: new Date("2027-01-28T03:00:00Z"),
      },
    });
    vi.mocked(runtime.store.updateTokensIfVersionMatches).mockResolvedValue({ updated: true, tokenVersion: 2 });

    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(401);
  });

  it("forwards 429 rate limit with retry-after", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: 429, code: "rate_limited", retryAfterSeconds: 3600 }), {
        status: 429,
        headers: { "content-type": "application/problem+json", "retry-after": "3600" },
      }),
    );
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("3600");
  });

  it("returns 503 when upstream fetch throws", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockRejectedValue(new Error("down"));
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(503);
  });

  it("returns 503 on unexpected non-zip status", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({ status: "ok", session: validSession() });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(503);
  });

  it("returns 503 when session store throws", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockRejectedValue(new Error("db down"));
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(503);
  });

  it("returns 503 when refresh hits a temporary error", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const runtime = createFakeRuntime();
    vi.mocked(runtime.store.findByCookieHash).mockResolvedValue({
      status: "ok",
      session: { ...validSession(), accessExpiresAt: new Date("2026-12-28T02:00:00Z") },
    });
    vi.mocked(runtime.apiClient.refreshTokens).mockResolvedValue({ status: "temporary_error", cause: "timeout" });
    const res = await forwardDataExport(exportReq(), runtime, fetchSpy);
    expect(res.status).toBe(503);
  });
});
