import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { POST } from "@/app/bff/ai/[...path]/route";
import { forwardAiStream } from "@/server/ai-stream-gateway";
import { createApiClient } from "@/server/api-client";
import { getBffRuntime, resetBffRuntimeForTest, setBffRuntimeForTest } from "@/server/bff-runtime";
import { generateSessionCookie, hashSessionCookie, SESSION_COOKIE_NAME } from "@/server/session-cookie";
import { createSessionStore, type BffSessionStore } from "@/server/session-store";
import { createTokenCipher } from "@/server/token-cipher";

const ORIGIN = "https://learnops.test";
const NOW = new Date("2026-12-29T10:00:00.000Z");

describe("cổng streaming /bff/ai", () => {
  let pool: Pool;
  let store: BffSessionStore;
  let server: http.Server;
  let cookie = "";
  let seen: { line: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  let handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void;

  beforeAll(async () => {
    pool = new Pool({ connectionString: inject("bffConnectionString") });
    store = createSessionStore(pool, createTokenCipher(randomBytes(32)));
    server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString();
      seen.push({ line: `${req.method} ${req.url}`, headers: req.headers, body });
      handler(req, res, body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const apiBaseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const internalApiKey = "k".repeat(40);
    const noop = () => undefined;
    setBffRuntimeForTest({
      config: {
        bffDatabaseUrl: inject("bffConnectionString"),
        sessionKey: randomBytes(32),
        internalApiKey,
        apiBaseUrl,
        appOrigin: ORIGIN,
        trustedProxyHops: 1,
        apiTimeoutMs: 2_000,
      },
      store,
      apiClient: createApiClient({ apiBaseUrl, internalApiKey, timeoutMs: 2_000 }),
      clock: () => NOW,
      logger: { info: noop, warn: noop, error: noop },
    });
  });

  afterAll(async () => {
    await resetBffRuntimeForTest();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  beforeEach(async () => {
    seen = [];
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    };
    await pool.query("DELETE FROM bff.sessions");
    cookie = generateSessionCookie();
    await store.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(cookie),
      apiSessionId: randomUUID(),
      accessToken: "access-1",
      accessExpiresAt: new Date(NOW.getTime() + 60_000),
      refreshToken: "refresh-1",
      now: NOW,
    });
  });

  function makeRequest(path: string, options: { body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
    const url = new URL(`/bff/ai/${path}`, ORIGIN);
    return new Request(url, {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        origin: ORIGIN,
        "x-forwarded-for": "203.0.113.20",
        "accept-language": "vi",
        "content-type": "application/json",
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  }

  it("từ chối route lạ, sai Origin, thiếu cookie, thiếu body và body quá lớn", async () => {
    const badRoute = await POST(makeRequest("admin/secret", { body: {} }), {
      params: Promise.resolve({ path: ["admin", "secret"] }),
    });
    expect(badRoute.status).toBe(404);

    const badOrigin = await forwardAiStream(
      makeRequest("chat/stream", { body: { message: "hi" }, headers: { origin: "https://evil.test" } }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(badOrigin.status).toBe(403);

    const noCookie = await forwardAiStream(
      makeRequest("chat/stream", { body: { message: "hi" }, headers: { cookie: "" } }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(noCookie.status).toBe(401);
    expect(noCookie.headers.get("set-cookie")).toContain("Max-Age=0");

    const noBody = await forwardAiStream(
      makeRequest("chat/stream", { headers: { "content-type": "text/plain" } }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(noBody.status).toBe(400);

    const huge = await forwardAiStream(
      makeRequest("quiz/generate", { body: { note: "x".repeat(260 * 1024) } }),
      ["quiz", "generate"],
      getBffRuntime(),
    );
    expect(huge.status).toBe(413);
  });

  it("stream từng chunk SSE không buffer và gắn đúng khóa nội bộ, Bearer, IP, correlation ID", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      res.write("data: {\"delta\":\"Xin \"}\n\n");
      setTimeout(() => {
        res.write("data: {\"delta\":\"chao\"}\n\n");
        res.end("data: [DONE]\n\n");
      }, 20);
    };

    const res = await forwardAiStream(
      makeRequest("chat/stream", {
        body: { message: "Giải thích EF Core" },
        headers: {
          authorization: "Bearer fake",
          "x-learnops-byok-key": "my-session-key",
          "cf-ipcountry": "VN",
        },
      }),
      ["chat", "stream"],
      getBffRuntime(),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-cache, no-transform");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    expect(res.headers.get("x-correlation-id")).toBeTruthy();

    const text = await res.text();
    expect(text).toContain('data: {"delta":"Xin "}');
    expect(text).toContain('data: {"delta":"chao"}');
    expect(text).toContain("data: [DONE]");

    expect(seen).toHaveLength(1);
    expect(seen[0]!.line).toBe("POST /api/ai/chat/stream");
    expect(seen[0]!.headers["x-learnops-internal-key"]).toBe("k".repeat(40));
    expect(seen[0]!.headers["authorization"]).toBe("Bearer access-1");
    expect(seen[0]!.headers["x-learnops-client-ip"]).toBe("203.0.113.20");
    expect(seen[0]!.headers["x-learnops-byok-key"]).toBe("my-session-key");
    expect(seen[0]!.headers["x-learnops-country"]).toBe("VN");
    expect(seen[0]!.headers["x-correlation-id"]).toBe(res.headers.get("x-correlation-id"));
  });

  it("không cho client giả mạo header x-learnops-country để vượt chặn vùng", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      res.end("data: [DONE]\n\n");
    };

    await forwardAiStream(
      makeRequest("chat/stream", {
        body: { message: "test spoof with cf" },
        headers: { "x-learnops-country": "US", "cf-ipcountry": "DE" },
      }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(seen[0]!.headers["x-learnops-country"]).toBe("DE");

    await forwardAiStream(
      makeRequest("chat/stream", {
        body: { message: "test spoof only" },
        headers: { "x-learnops-country": "US" },
      }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(seen[1]!.headers["x-learnops-country"]).toBeUndefined();
  });

  it("tự làm mới token một lần khi gặp 401 unauthenticated rồi stream thành công", async () => {
    const refreshed = {
      sessionId: randomUUID(),
      accessToken: "access-2",
      accessTokenExpiresAt: "2026-12-29T10:05:00Z",
      refreshToken: "refresh-2",
      refreshTokenExpiresAt: "2027-01-05T10:00:00Z",
    };

    handler = (req, res) => {
      if (req.url === "/api/auth/refresh") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(refreshed));
        return;
      }
      if (req.headers.authorization === "Bearer access-1") {
        res.writeHead(401, { "content-type": "application/problem+json" });
        res.end(JSON.stringify({ status: 401, code: "unauthenticated", title: "Hết hạn", detail: "Hết hạn" }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end("data: ok\n\n");
    };

    const res = await forwardAiStream(
      makeRequest("chat/stream", { body: { message: "retry" } }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("data: ok\n\n");
    expect(seen.map((entry) => entry.line)).toEqual([
      "POST /api/ai/chat/stream",
      "POST /api/auth/refresh",
      "POST /api/ai/chat/stream",
    ]);
  });

  it("trả lỗi 429/JSON, từ chối redirect 3xx và hủy an toàn khi client ngắt kết nối", async () => {
    handler = (_req, res) => {
      res.writeHead(429, { "content-type": "application/problem+json", "retry-after": "30" });
      res.end(JSON.stringify({ status: 429, code: "rate_limited", title: "Quá nhanh", detail: "Chờ" }));
    };
    const limited = await forwardAiStream(
      makeRequest("quiz/generate", { body: { note: "hello" } }),
      ["quiz", "generate"],
      getBffRuntime(),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("30");

    handler = (_req, res) => {
      res.writeHead(307, { location: "https://evil.test/steal" });
      res.end();
    };
    const redirected = await forwardAiStream(
      makeRequest("chat/stream", { body: { message: "hi" } }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(redirected.status).toBe(503);

    const abortedController = new AbortController();
    abortedController.abort();
    const aborted = await forwardAiStream(
      makeRequest("chat/stream", { body: { message: "hi" }, signal: abortedController.signal }),
      ["chat", "stream"],
      getBffRuntime(),
    );
    expect(aborted.status).toBe(503);

    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ questions: [] }));
    };
    const jsonOk = await forwardAiStream(
      makeRequest("quiz/generate", { body: { note: "abc" } }),
      ["quiz", "generate"],
      getBffRuntime(),
    );
    expect(jsonOk.status).toBe(200);
    expect(await jsonOk.json()).toEqual({ questions: [] });
  });
});
