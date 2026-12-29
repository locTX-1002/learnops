import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import * as route from "@/app/bff/api/[...path]/route";
import { createApiClient } from "@/server/api-client";
import { resetBffRuntimeForTest, setBffRuntimeForTest } from "@/server/bff-runtime";
import { generateSessionCookie, hashSessionCookie, SESSION_COOKIE_NAME } from "@/server/session-cookie";
import { createSessionStore, type BffSessionStore } from "@/server/session-store";
import { createTokenCipher } from "@/server/token-cipher";

const ORIGIN = "https://learnops.test";
const NOW = new Date("2026-12-26T10:00:00.000Z");
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Seen {
  line: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}
type Answer = (seen: Seen) => { status: number; body?: unknown; headers?: Record<string, string> };

describe("cổng chung /bff/api", () => {
  let pool: Pool;
  let store: BffSessionStore;
  let server: http.Server;
  let seen: Seen[] = [];
  let answer: Answer;
  let logs: string[] = [];
  let cookie = "";

  beforeAll(async () => {
    pool = new Pool({ connectionString: inject("bffConnectionString") });
    store = createSessionStore(pool, createTokenCipher(randomBytes(32)));
    server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const request = { line: `${req.method} ${req.url}`, headers: req.headers, body: Buffer.concat(chunks).toString() };
      seen.push(request);
      const reply = answer(request);
      res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
      res.end(reply.body === undefined ? undefined : JSON.stringify(reply.body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const log = (event: string, fields?: object) => void logs.push(JSON.stringify({ event, ...fields }));
    const apiBaseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const internalApiKey = "k".repeat(40);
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
      logger: { info: log, warn: log, error: log },
    });
  });

  afterAll(async () => {
    await resetBffRuntimeForTest();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  beforeEach(async () => {
    seen = [];
    logs = [];
    answer = () => ({ status: 200, body: { ok: true } });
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

  function call(method: Method, path: string, options: { body?: unknown; headers?: Record<string, string> } = {}) {
    const url = new URL(path, ORIGIN);
    const request = new Request(url, {
      method,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        "x-forwarded-for": "203.0.113.10",
        ...(method === "GET" ? {} : { origin: ORIGIN }),
        ...(options.body === undefined ? {} : { "content-type": "application/json" }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const segments = url.pathname.replace("/bff/api/", "").split("/").map(decodeURIComponent);
    return route[method](request, { params: Promise.resolve({ path: segments }) });
  }

  const refreshed = {
    sessionId: randomUUID(),
    accessToken: "access-2",
    accessTokenExpiresAt: "2026-12-26T10:05:00Z",
    refreshToken: "refresh-2",
    refreshTokenExpiresAt: "2027-01-02T10:00:00Z",
  };

  it("chuyển mã quốc gia của Cloudflare, bỏ mã trình duyệt tự gửi (BR-32)", async () => {
    await call("POST", "/bff/api/notes/n1/ai-questions", { headers: { "cf-ipcountry": "DE", "x-learnops-country": "VN" } });
    await call("GET", "/bff/api/ai/status", { headers: { "x-learnops-country": "VN" } });
    expect(seen.map((request) => request.headers["x-learnops-country"])).toEqual(["DE", undefined]);
  });

  it("chuyển đủ phương thức, query, body, IP; gắn token ở máy chủ và không để lộ token", async () => {
    answer = ({ line }) => (line.startsWith("DELETE") ? { status: 204 } : { status: 201, body: { id: "n1" } });
    const created = await call("POST", "/bff/api/notes?x=a%20b", { body: { title: "Lỗi" }, headers: { authorization: "Bearer gia" } });
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ id: "n1" });
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect(created.headers.get("set-cookie")).toBeNull();
    const deleted = await call("DELETE", "/bff/api/notes/n1");
    expect(deleted.status).toBe(204);

    expect(seen.map((request) => request.line)).toEqual(["POST /api/notes?x=a%20b", "DELETE /api/notes/n1"]);
    expect(JSON.parse(seen[0]!.body)).toEqual({ title: "Lỗi" });
    expect(seen[1]!.body).toBe("");
    for (const { headers } of seen) {
      expect(headers.authorization).toBe("Bearer access-1");
      expect(headers["x-learnops-client-ip"]).toBe("203.0.113.10");
      expect(headers.cookie).toBeUndefined();
    }
  });

  it("chỉ mở API dữ liệu: /api/auth, đường dẫn lạ và ký tự thoát thư mục đều 404, không gọi API", async () => {
    for (const path of [
      "/bff/api/auth/refresh",
      "/bff/api/auth/logout",
      "/bff/api/health",
      "/bff/api/notes/%2e%2e%2fauth%2frefresh",
      "/bff/api/notes/a%2Fb",
      "/bff/api/notes/a%3Fb",
    ]) {
      const response = await call("GET", path);
      expect(response.status, path).toBe(404);
    }
    expect(seen).toEqual([]);
  });

  it("chỉ mở thêm đúng hai lệnh xác thực bằng POST; lệnh trả token vẫn 404", async () => {
    answer = () => ({ status: 204 });
    const body = { password: "x" };
    for (const path of ["auth/password/change", "auth/reauthenticate"]) {
      expect((await call("POST", `/bff/api/${path}`, { body })).status, path).toBe(204);
      expect((await call("GET", `/bff/api/${path}`)).status, path).toBe(404);
    }
    for (const path of ["auth/login", "auth/refresh", "auth/logout", "auth/password", "auth/password/change/x", "auth/password-reset/complete"]) {
      expect((await call("POST", `/bff/api/${path}`, { body })).status, path).toBe(404);
    }
    expect(seen.map((request) => request.line)).toEqual(["POST /api/auth/password/change", "POST /api/auth/reauthenticate"]);
    expect(logs.join()).not.toContain('"x"');
  });

  it("sai mật khẩu khi xác thực lại là 401 nhưng phiên vẫn còn: chuyển nguyên lỗi, không xóa cookie", async () => {
    answer = () => ({ status: 401, body: { status: 401, code: "invalid_credentials" } });
    const response = await call("POST", "/bff/api/auth/reauthenticate", { body: { password: "sai" } });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("invalid_credentials");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(seen).toHaveLength(1);
  });

  it("TC-100 lệnh ghi thiếu hoặc sai Origin bị chặn 403, không gọi API; đọc thì không cần Origin", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      for (const origin of ["https://evil.test", "null", ""]) {
        const response = await call(method, "/bff/api/notes/n1", { headers: { origin } });
        expect(response.status, `${method} ${origin}`).toBe(403);
      }
    }
    expect(seen).toEqual([]);
    expect((await call("GET", "/bff/api/notes")).status).toBe(200);
  });

  it("access token bị từ chối: làm mới một lần rồi gọi lại đúng lệnh cũ", async () => {
    answer = ({ line, headers }) => {
      if (line === "POST /api/auth/refresh") return { status: 200, body: refreshed };
      return headers.authorization === "Bearer access-2"
        ? { status: 200, body: { saved: true } }
        : { status: 401, body: { status: 401, code: "unauthenticated" } };
    };
    const response = await call("PUT", "/bff/api/notes/n1", { body: { title: "Nháp" } });
    expect(response.status).toBe(200);
    expect(seen.map((request) => request.line)).toEqual([
      "PUT /api/notes/n1",
      "POST /api/auth/refresh",
      "PUT /api/notes/n1",
    ]);
    expect(seen[2]!.body).toBe(seen[0]!.body);
  });

  it("hết phiên thật: 401 và xóa cookie; không lặp vô hạn khi token mới cũng bị từ chối", async () => {
    answer = ({ line }) =>
      line === "POST /api/auth/refresh"
        ? { status: 200, body: refreshed }
        : { status: 401, body: { status: 401, code: "unauthenticated" } };
    const refused = await call("GET", "/bff/api/dashboard");
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { code: string }).code).toBe("unauthenticated");
    expect(refused.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect(seen).toHaveLength(3);

    cookie = "khong-co-phien";
    seen = [];
    expect((await call("GET", "/bff/api/dashboard")).status).toBe(401);
    cookie = "";
    expect((await call("GET", "/bff/api/dashboard")).status).toBe(401);
    expect(seen).toEqual([]);
  });

  it("làm mới gặp lỗi tạm thời thì 503 và giữ phiên, không bắt đăng nhập lại", async () => {
    answer = ({ line }) =>
      line === "POST /api/auth/refresh"
        ? { status: 500, body: { code: "internal_error" } }
        : { status: 401, body: { status: 401, code: "unauthenticated" } };
    const response = await call("GET", "/bff/api/dashboard");
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect((await store.findByCookieHash(hashSessionCookie(cookie))).status).toBe("ok");
  });

  it("giữ trường màn hình cần khi xung đột phiên bản, bỏ trường lạ; khóa nội bộ sai thành 503", async () => {
    answer = () => ({
      status: 409,
      body: { code: "version_conflict", status: 409, currentVersion: 4, server: { title: "Bản mới" }, stack: "bí mật" },
      headers: { "retry-after": "7" },
    });
    const conflict = await call("PUT", "/bff/api/notes/n1", { body: { version: 3 } });
    expect(conflict.status).toBe(409);
    expect(conflict.headers.get("retry-after")).toBe("7");
    expect(await conflict.json()).toEqual({
      code: "version_conflict",
      status: 409,
      currentVersion: 4,
      server: { title: "Bản mới" },
    });
    answer = () => ({ status: 401, body: { code: "internal_key_invalid" } });
    expect((await call("GET", "/bff/api/notes")).status).toBe(503);
  });

  it("TC-172 nhận nội dung 200 KB toàn ký tự phải thoát, chặn quá cỡ bằng 413; body hỏng 400; log không có nội dung", async () => {
    const content = "\u0001".repeat(204_800);
    expect((await call("PUT", "/bff/api/notes/n1", { body: { content } })).status).toBe(200);
    expect(JSON.parse(seen[0]!.body)).toEqual({ content });
    expect((await call("PUT", "/bff/api/notes/n1", { body: { content: content + "\u0001".repeat(4_096) } })).status).toBe(413);
    expect((await call("PUT", "/bff/api/notes/n1", { body: ["mảng"] })).status).toBe(400);
    expect(seen).toHaveLength(1);

    answer = () => ({ status: 500, body: { code: "internal_error" } });
    await call("PUT", "/bff/api/notes/n1", { body: { content: "nhật ký riêng" } });
    expect(logs.join()).toContain("api/notes");
    expect(logs.join()).not.toMatch(/nhật ký riêng|access-1|refresh-1/);
  });
});
