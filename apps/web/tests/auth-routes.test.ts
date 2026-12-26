import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import * as loginRoute from "@/app/bff/auth/login/route";
import * as logoutRoute from "@/app/bff/auth/logout/route";
import * as passwordResetCompleteRoute from "@/app/bff/auth/password-reset/complete/route";
import * as passwordResetLinkRoute from "@/app/bff/auth/password-reset/link/route";
import * as passwordResetRoute from "@/app/bff/auth/password-reset/route";
import * as signupCompleteRoute from "@/app/bff/auth/signup/complete/route";
import * as signupLinkRoute from "@/app/bff/auth/signup/link/route";
import * as signupRoute from "@/app/bff/auth/signup/route";
import * as signupVerifyCodeRoute from "@/app/bff/auth/signup/verify-code/route";
import { createApiClient } from "@/server/api-client";
import { SESSION_COOKIE_MAX_AGE_SECONDS } from "@/server/bff-http";
import { resetBffRuntimeForTest, setBffRuntimeForTest } from "@/server/bff-runtime";
import { normalizeIp } from "@/server/client-ip";
import type { BffLogger } from "@/server/logger";
import {
  generateSessionCookie,
  hashSessionCookie,
  readSessionCookieFromHeader,
  SESSION_COOKIE_NAME,
} from "@/server/session-cookie";
import { getRefreshInFlightMap, resolveSessionByCookie } from "@/server/session-refresh";
import { createSessionStore, type BffSessionStore } from "@/server/session-store";
import { createTokenCipher } from "@/server/token-cipher";

interface RecordedApiRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
}

interface LogEntry {
  level: "info" | "warn" | "error";
  event: string;
  fields: Record<string, unknown>;
}

function createMemoryLogger(): { logger: BffLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const push =
    (level: LogEntry["level"]) =>
    (event: string, fields: Record<string, unknown> = {}) => {
      entries.push({ level, event, fields });
    };
  return {
    logger: { info: push("info"), warn: push("warn"), error: push("error") },
    entries,
  };
}

function listen(
  handler: http.RequestListener,
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function readNodeRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Dùng biên ký tự hex cho mã 6 số để tránh báo giả khi dãy số trùng trong UUID/traceId.
function assertLogsHaveNoSecrets(
  entries: LogEntry[],
  options: {
    mustContainTraceId?: string;
    secrets?: readonly string[];
    otpCodes?: readonly string[];
  },
): void {
  expect(entries.length).toBeGreaterThan(0);
  const serialized = JSON.stringify(entries);
  if (options.mustContainTraceId) {
    expect(serialized).toContain(options.mustContainTraceId);
  }
  for (const secret of options.secrets ?? []) {
    if (secret.length > 0) {
      expect(serialized).not.toContain(secret);
    }
  }
  for (const code of options.otpCodes ?? []) {
    const regex = new RegExp(`(?<![0-9a-fA-F])${escapeRegExp(code)}(?![0-9a-fA-F])`);
    expect(serialized).not.toMatch(regex);
  }
}

const APP_ORIGIN = "https://learnops.test";
const INTERNAL_KEY = "k".repeat(40);
const BASE_TIME = new Date("2026-12-26T10:00:00.000Z");

const ALL_ROUTES = [
  { name: "signup", path: "/bff/auth/signup", mod: signupRoute, noReferrer: true },
  { name: "signup/link", path: "/bff/auth/signup/link", mod: signupLinkRoute, noReferrer: true },
  {
    name: "signup/verify-code",
    path: "/bff/auth/signup/verify-code",
    mod: signupVerifyCodeRoute,
    noReferrer: true,
  },
  {
    name: "signup/complete",
    path: "/bff/auth/signup/complete",
    mod: signupCompleteRoute,
    noReferrer: true,
  },
  { name: "password-reset", path: "/bff/auth/password-reset", mod: passwordResetRoute, noReferrer: true },
  { name: "password-reset/link", path: "/bff/auth/password-reset/link", mod: passwordResetLinkRoute, noReferrer: true },
  {
    name: "password-reset/complete",
    path: "/bff/auth/password-reset/complete",
    mod: passwordResetCompleteRoute,
    noReferrer: true,
  },
  { name: "login", path: "/bff/auth/login", mod: loginRoute, noReferrer: false },
  { name: "logout", path: "/bff/auth/logout", mod: logoutRoute, noReferrer: false },
] as const;

function makePostRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  const defaultHeaders: Record<string, string> = {
    origin: APP_ORIGIN,
    "content-type": "application/json",
    "user-agent": "LearnOpsBrowser/1.0",
    "x-forwarded-for": "203.0.113.10",
  };
  return new Request(`${APP_ORIGIN}${path}`, {
    method: "POST",
    headers: { ...defaultHeaders, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeStreamPostRequest(
  path: string,
  bytes: Uint8Array,
  headers: Record<string, string> = {},
): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 2048) {
        controller.enqueue(bytes.subarray(i, i + 2048));
      }
      controller.close();
    },
  });
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: {
      origin: APP_ORIGIN,
      "content-type": "application/json",
      "user-agent": "LearnOpsBrowser/1.0",
      "x-forwarded-for": "203.0.113.10",
      ...headers,
    },
    body: stream,
    duplex: "half",
  };
  return new Request(`${APP_ORIGIN}${path}`, init);
}

function buildExactJsonBytes(size: number, prefix: string, suffix: string): Uint8Array {
  const enc = new TextEncoder();
  const fill = size - enc.encode(prefix).length - enc.encode(suffix).length;
  return enc.encode(`${prefix}${"a".repeat(fill)}${suffix}`);
}

function sampleApiLoginPayload(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: "7d0b6c2e-1f7a-4a59-9a8e-2b8f0c1d3e44",
    accessToken: "eyJhbGciOiJFUzI1NiIs.access-secret-token",
    accessTokenExpiresAt: "2026-12-26T10:05:00.000Z",
    refreshToken: "rt_refresh_secret_token_value",
    refreshTokenExpiresAt: "2027-01-02T10:00:00.000Z",
    user: {
      id: "0f4c3a8e-9b1d-4c2e-8f6a-1d2e3f4a5b6c",
      email: "loc@example.com",
      displayName: "Lộc",
      uiLanguage: "vi",
      uiTheme: "system",
    },
    ...overrides,
  };
}

describe("10b2 BFF auth routes", () => {
  let pool: Pool;
  let cipher: ReturnType<typeof createTokenCipher>;
  let baseStore: BffSessionStore;
  let apiServer: http.Server;
  let apiBaseUrl = "";
  let targetServer: http.Server;
  let targetBaseUrl = "";
  let targetHitCount = 0;
  let recorded: RecordedApiRequest[] = [];
  let apiHandler: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    bodyText: string,
  ) => void | Promise<void> = (_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  };
  let now = BASE_TIME;
  let logEntries: LogEntry[] = [];
  let logger: BffLogger;

  function configureRuntime(overrides: {
    store?: BffSessionStore;
    apiBaseUrl?: string;
    timeoutMs?: number;
    trustedProxyHops?: number;
  } = {}) {
    setBffRuntimeForTest({
      config: {
        bffDatabaseUrl: inject("bffConnectionString"),
        sessionKey: randomBytes(32),
        internalApiKey: INTERNAL_KEY,
        apiBaseUrl: overrides.apiBaseUrl ?? apiBaseUrl,
        appOrigin: APP_ORIGIN,
        trustedProxyHops: overrides.trustedProxyHops ?? 1,
        apiTimeoutMs: overrides.timeoutMs ?? 2_000,
      },
      store: overrides.store ?? baseStore,
      apiClient: createApiClient({
        apiBaseUrl: overrides.apiBaseUrl ?? apiBaseUrl,
        internalApiKey: INTERNAL_KEY,
        timeoutMs: overrides.timeoutMs ?? 2_000,
      }),
      clock: () => now,
      logger,
    });
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: inject("bffConnectionString") });
    cipher = createTokenCipher(randomBytes(32));
    baseStore = createSessionStore(pool, cipher);

    const target = await listen((_req, res) => {
      targetHitCount += 1;
      res.writeHead(200);
      res.end("redirect-target");
    });
    targetServer = target.server;
    targetBaseUrl = target.baseUrl;

    const api = await listen(async (req, res) => {
      const bodyText = await readNodeRequestBody(req);
      recorded.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        bodyText,
      });
      await apiHandler(req, res, bodyText);
    });
    apiServer = api.server;
    apiBaseUrl = api.baseUrl;
  });

  afterAll(async () => {
    await resetBffRuntimeForTest();
    await closeServer(apiServer);
    await closeServer(targetServer);
    await pool.end();
  });

  beforeEach(async () => {
    recorded = [];
    targetHitCount = 0;
    now = BASE_TIME;
    getRefreshInFlightMap().clear();
    await pool.query("DELETE FROM bff.sessions");
    const mem = createMemoryLogger();
    logger = mem.logger;
    logEntries = mem.entries;
    configureRuntime();
  });

  it("tất cả route export runtime = 'nodejs' và dynamic = 'force-dynamic'", () => {
    for (const route of ALL_ROUTES) {
      expect(route.mod.runtime).toBe("nodejs");
      expect(route.mod.dynamic).toBe("force-dynamic");
      expect(route.mod.POST).toBeTypeOf("function");
    }
  });

  it("tự kiểm assertLogsHaveNoSecrets bắt được secret và mã OTP 6 số", () => {
    const sample = [{ level: "warn" as const, event: "test", fields: { msg: "code 482915", traceId: "tid-1" } }];
    expect(() =>
      assertLogsHaveNoSecrets(sample, { mustContainTraceId: "tid-1", otpCodes: ["482915"] }),
    ).toThrow();

    const secretSample = [{ level: "info" as const, event: "test", fields: { pw: "my-secret-pw" } }];
    expect(() => assertLogsHaveNoSecrets(secretSample, { secrets: ["my-secret-pw"] })).toThrow();

    const emptySample: LogEntry[] = [];
    expect(() => assertLogsHaveNoSecrets(emptySample, {})).toThrow();
  });

  it("TC-55 login trả 200 chỉ gồm user, cookie đủ thuộc tính 90 ngày, DB mã hóa và log sạch", async () => {
    const payload = sampleApiLoginPayload();
    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    const password = "mat-khau-rat-bi-mat-123";
    const res = await loginRoute.POST(
      makePostRequest("/bff/auth/login", {
        email: "loc@example.com",
        password,
        turnstileToken: "ts-secret-token",
      }),
    );
    const bodyText = await res.text();
    const body = JSON.parse(bodyText) as Record<string, unknown>;

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ user: payload.user });
    expect(bodyText).not.toContain(payload.accessToken);
    expect(bodyText).not.toContain(payload.refreshToken);
    expect(bodyText).not.toContain(payload.sessionId);

    const headersText = JSON.stringify(Array.from(res.headers.entries()));
    expect(headersText).not.toContain(payload.accessToken);
    expect(headersText).not.toContain(payload.refreshToken);
    expect(headersText).not.toContain(payload.sessionId);

    const setCookie = res.headers.get("set-cookie") ?? "";
    const rawCookie = readSessionCookieFromHeader(setCookie.split(";")[0]);
    expect(rawCookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=${rawCookie}`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain(`Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`);
    expect(setCookie.toLowerCase()).not.toContain("domain=");

    const dbRows = await pool.query<{
      cookie_hash: Buffer;
      api_session_id: string;
      access_token_enc: Buffer;
      refresh_token_enc: Buffer;
    }>("SELECT cookie_hash, api_session_id, access_token_enc, refresh_token_enc FROM bff.sessions");
    expect(dbRows.rowCount).toBe(1);
    const row = dbRows.rows[0]!;
    expect(row.cookie_hash.equals(hashSessionCookie(rawCookie!))).toBe(true);
    expect(row.api_session_id).toBe(payload.sessionId);
    expect(row.access_token_enc.includes(Buffer.from(payload.accessToken))).toBe(false);
    expect(row.refresh_token_enc.includes(Buffer.from(payload.refreshToken))).toBe(false);

    const traceId = recorded[0]?.headers["x-correlation-id"] as string;
    expect(traceId).toBeTruthy();
    assertLogsHaveNoSecrets(logEntries, {
      mustContainTraceId: traceId,
      secrets: [
        "loc@example.com",
        password,
        "Lộc",
        "ts-secret-token",
        payload.accessToken,
        payload.refreshToken,
        rawCookie!,
        "203.0.113.10",
      ],
    });
  });

  it("TC-55 signup/complete chuyển displayName, trả 201 chỉ user; API trả thiếu displayName thì 503", async () => {
    const payload = sampleApiLoginPayload();
    apiHandler = (_req, res) => {
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    const res1 = await signupCompleteRoute.POST(
      makePostRequest("/bff/auth/signup/complete", {
        linkToken: "sg_secret_link_token",
        displayName: "Lộc",
        password: "mat-khau-moi-cua-loc",
      }),
    );
    const json1 = (await res1.json()) as Record<string, unknown>;
    expect(res1.status).toBe(201);
    expect(res1.headers.get("cache-control")).toBe("no-store");
    expect(res1.headers.get("referrer-policy")).toBe("no-referrer");
    expect(json1).toEqual({ user: payload.user });
    expect(JSON.parse(recorded[0]!.bodyText)).toEqual({
      linkToken: "sg_secret_link_token",
      displayName: "Lộc",
      password: "mat-khau-moi-cua-loc",
      userAgent: "LearnOpsBrowser/1.0",
    });

    // BR-49: tên luôn có, nên API trả thiếu hoặc sai kiểu là hợp đồng hỏng, không cấp phiên.
    for (const displayName of [undefined, null, "", 1]) {
      apiHandler = (_req, res) => {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ ...payload, user: { ...payload.user, displayName } }));
      };
      const broken = await signupCompleteRoute.POST(
        makePostRequest("/bff/auth/signup/complete", {
          completionToken: "ct_secret_ticket",
          password: "mat-khau-moi-cua-loc",
        }),
      );
      expect(broken.status).toBe(503);
      expect(broken.headers.get("set-cookie")).toBeNull();
    }

    const setCookie = res1.headers.get("set-cookie") ?? "";
    const rawCookie = readSessionCookieFromHeader(setCookie.split(";")[0])!;
    assertLogsHaveNoSecrets(logEntries, {
      mustContainTraceId: recorded[0]?.headers["x-correlation-id"] as string,
      secrets: [
        "sg_secret_link_token",
        "ct_secret_ticket",
        "mat-khau-moi-cua-loc",
        "Lộc",
        payload.accessToken,
        payload.refreshToken,
        rawCookie,
        "203.0.113.10",
      ],
    });
  });

  it("luồng vui signup, signup/link (token trong body, không ở URL trình duyệt) và signup/verify-code", async () => {
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/signup") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            codeExpiresAt: "2026-12-26T10:15:00Z",
            resendAvailableAt: "2026-12-26T10:01:00Z",
            extra: "bo-di",
          }),
        );
        return;
      }
      if (req.url === "/api/auth/signup/links/sg_abc%2B123") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            email: "lo***@example.com",
            expiresAt: "2026-12-27T10:00:00Z",
            extra: "bo-di",
          }),
        );
        return;
      }
      if (req.url === "/api/auth/signup/verify-code") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            completionToken: "ct_9Lm",
            expiresAt: "2026-12-26T10:29:00Z",
            extra: "bo-di",
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const rSignup = await signupRoute.POST(
      makePostRequest("/bff/auth/signup", {
        email: "loc@example.com",
        turnstileToken: "0.ts",
        language: "vi",
        role: "admin",
      }),
    );
    expect(rSignup.status).toBe(202);
    expect(rSignup.headers.get("cache-control")).toBe("no-store");
    expect(rSignup.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await rSignup.json()).toEqual({
      codeExpiresAt: "2026-12-26T10:15:00Z",
      resendAvailableAt: "2026-12-26T10:01:00Z",
    });
    expect(JSON.parse(recorded[0]!.bodyText)).toEqual({
      email: "loc@example.com",
      turnstileToken: "0.ts",
      language: "vi",
    });

    const rLink = await signupLinkRoute.POST(
      makePostRequest("/bff/auth/signup/link", { token: "sg_abc+123", extra: true }),
    );
    expect(rLink.status).toBe(200);
    expect(rLink.headers.get("cache-control")).toBe("no-store");
    expect(rLink.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await rLink.json()).toEqual({
      email: "lo***@example.com",
      expiresAt: "2026-12-27T10:00:00Z",
    });
    expect(recorded[1]!.method).toBe("GET");
    expect(recorded[1]!.url).toBe("/api/auth/signup/links/sg_abc%2B123");

    const rVerify = await signupVerifyCodeRoute.POST(
      makePostRequest("/bff/auth/signup/verify-code", {
        email: "loc@example.com",
        code: "482915",
        extra: "bo",
      }),
    );
    expect(rVerify.status).toBe(200);
    expect(rVerify.headers.get("cache-control")).toBe("no-store");
    expect(rVerify.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await rVerify.json()).toEqual({
      completionToken: "ct_9Lm",
      expiresAt: "2026-12-26T10:29:00Z",
    });
    expect(JSON.parse(recorded[2]!.bodyText)).toEqual({
      email: "loc@example.com",
      code: "482915",
    });

    assertLogsHaveNoSecrets(logEntries, {
      secrets: ["loc@example.com", "sg_abc+123", "sg_abc%2B123", "ct_9Lm", "0.ts"],
      otpCodes: ["482915"],
    });
  });

  it("TC-47, TC-48 đặt lại mật khẩu: token chỉ trong body, đổi xong có cookie phiên mới, không trả token", async () => {
    const payload = sampleApiLoginPayload();
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/password-reset") {
        res.writeHead(202);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          req.method === "GET" ? { email: "lo***@example.com", expiresAt: "2026-12-26T10:30:00Z" } : payload,
        ),
      );
    };

    const asked = await passwordResetRoute.POST(
      makePostRequest("/bff/auth/password-reset", { email: "loc@example.com", turnstileToken: "0.ts", extra: "bo" }),
    );
    expect(asked.status).toBe(202);
    expect(await asked.json()).toEqual({});
    expect(JSON.parse(recorded[0]!.bodyText)).toEqual({ email: "loc@example.com", turnstileToken: "0.ts" });

    const link = await passwordResetLinkRoute.POST(
      makePostRequest("/bff/auth/password-reset/link", { token: "pr_abc+123" }),
    );
    expect(await link.json()).toEqual({ email: "lo***@example.com", expiresAt: "2026-12-26T10:30:00Z" });
    expect(recorded[1]).toMatchObject({ method: "GET", url: "/api/auth/password-reset/links/pr_abc%2B123" });

    const done = await passwordResetCompleteRoute.POST(
      makePostRequest("/bff/auth/password-reset/complete", {
        token: "pr_abc+123",
        password: "mat-khau-moi-cua-loc",
        userAgent: "gia-mao",
      }),
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ user: payload.user });
    expect(readSessionCookieFromHeader(done.headers.get("set-cookie"))).toBeTruthy();
    expect(JSON.parse(recorded[2]!.bodyText)).toEqual({
      token: "pr_abc+123",
      password: "mat-khau-moi-cua-loc",
      userAgent: "LearnOpsBrowser/1.0",
    });
    assertLogsHaveNoSecrets(logEntries, {
      secrets: ["loc@example.com", "pr_abc", "mat-khau-moi-cua-loc", payload.accessToken, payload.refreshToken, "0.ts"],
    });
  });

  it("TC-56 đăng xuất thu hồi phiên, xóa dòng DB, xóa cookie; dùng lại cookie cũ coi như hết phiên", async () => {
    const payload = sampleApiLoginPayload();
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }
      if (req.url === "/api/auth/logout") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const loginRes = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "secret" }),
    );
    const rawCookie = readSessionCookieFromHeader(loginRes.headers.get("set-cookie")!.split(";")[0])!;

    const logoutRes = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, {
        cookie: `${SESSION_COOKIE_NAME}=${rawCookie}`,
      }),
    );
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get("cache-control")).toBe("no-store");
    const clearCookie = logoutRes.headers.get("set-cookie") ?? "";
    expect(clearCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(clearCookie).toContain("Max-Age=0");
    expect(clearCookie).toContain("HttpOnly");
    expect(clearCookie).toContain("Secure");
    expect(clearCookie).toContain("SameSite=Lax");
    expect(clearCookie.toLowerCase()).not.toContain("domain=");

    expect(recorded[1]!.url).toBe("/api/auth/logout");
    expect(recorded[1]!.headers.authorization).toBe(`Bearer ${payload.accessToken}`);

    const afterLookup = await resolveSessionByCookie(rawCookie, {
      store: baseStore,
      apiClient: createApiClient({ apiBaseUrl, internalApiKey: INTERNAL_KEY }),
      clock: () => now,
      logger,
    });
    expect(afterLookup).toEqual({ status: "expired", reason: "not_found" });
  });

  it("mốc biên access token hết hạn lúc đăng xuất (exp - 1s, exp, exp + 1s)", async () => {
    const exp = new Date(BASE_TIME.getTime() + 5 * 60_000);

    async function seed(cookieToken: string) {
      await baseStore.createSession({
        id: randomUUID(),
        cookieHash: hashSessionCookie(cookieToken),
        apiSessionId: randomUUID(),
        accessToken: "access-old",
        accessExpiresAt: exp,
        refreshToken: "rt_old",
        now: BASE_TIME,
      });
    }

    apiHandler = (req, res) => {
      if (req.url === "/api/auth/refresh") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            sessionId: randomUUID(),
            accessToken: "access-refreshed",
            accessTokenExpiresAt: new Date(exp.getTime() + 10 * 60_000).toISOString(),
            refreshToken: "rt_refreshed",
            refreshTokenExpiresAt: new Date(exp.getTime() + 7 * 86_400_000).toISOString(),
          }),
        );
        return;
      }
      res.writeHead(204);
      res.end();
    };

    // Trước mốc exp - 1s: không làm mới.
    const c1 = generateSessionCookie();
    await seed(c1);
    now = new Date(exp.getTime() - 1_000);
    const r1 = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${c1}` }),
    );
    expect(r1.status).toBe(204);
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/logout"]);
    expect(recorded[0]!.headers.authorization).toBe("Bearer access-old");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);

    // Đúng mốc exp: làm mới trước rồi mới đăng xuất bằng token mới.
    recorded = [];
    const c2 = generateSessionCookie();
    await seed(c2);
    now = exp;
    const r2 = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${c2}` }),
    );
    expect(r2.status).toBe(204);
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/refresh", "/api/auth/logout"]);
    expect(recorded[1]!.headers.authorization).toBe("Bearer access-refreshed");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);

    // Sau mốc exp + 1s: làm mới trước rồi mới đăng xuất bằng token mới.
    recorded = [];
    const c3 = generateSessionCookie();
    await seed(c3);
    now = new Date(exp.getTime() + 1_000);
    const r3 = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${c3}` }),
    );
    expect(r3.status).toBe(204);
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/refresh", "/api/auth/logout"]);
    expect(recorded[1]!.headers.authorization).toBe("Bearer access-refreshed");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);
  });

  it("đăng xuất khi API lỗi 500, khi refresh lỗi, khi không có/lạ cookie và khi dòng hỏng đều trả 204 và xóa sạch", async () => {
    // 1. API logout trả 500 -> vẫn 204, xóa dòng và cookie.
    const c1 = generateSessionCookie();
    await baseStore.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(c1),
      apiSessionId: randomUUID(),
      accessToken: "access-1",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 300_000),
      refreshToken: "rt_1",
      now: BASE_TIME,
    });
    apiHandler = (_req, res) => {
      res.writeHead(500, { "content-type": "application/problem+json" });
      res.end('{"status":500,"code":"internal_error"}');
    };
    const r1 = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${c1}` }),
    );
    expect(r1.status).toBe(204);
    expect(r1.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);

    // 2. Token hết hạn và API refresh trả 500 -> vẫn 204, xóa dòng và cookie.
    const c2 = generateSessionCookie();
    await baseStore.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(c2),
      apiSessionId: randomUUID(),
      accessToken: "access-2",
      accessExpiresAt: new Date(BASE_TIME.getTime() - 1_000),
      refreshToken: "rt_2",
      now: BASE_TIME,
    });
    const r2 = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${c2}` }),
    );
    expect(r2.status).toBe(204);
    expect(r2.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);

    // 3. Không có cookie, cookie lạ, cookie sai định dạng -> 204, xóa cookie, không gọi API.
    recorded = [];
    for (const cookieHeader of [undefined, `${SESSION_COOKIE_NAME}=ngan`, `${SESSION_COOKIE_NAME}=${generateSessionCookie()}`]) {
      const headers: Record<string, string> = cookieHeader ? { cookie: cookieHeader } : {};
      const r = await logoutRoute.POST(makePostRequest("/bff/auth/logout", undefined, headers));
      expect(r.status).toBe(204);
      expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
    }
    expect(recorded).toHaveLength(0);

    // 4. Dòng giải mã hỏng -> 204, xóa cookie, xóa luôn dòng hỏng, không gọi API.
    const cCorrupt = generateSessionCookie();
    const corruptId = randomUUID();
    await baseStore.createSession({
      id: corruptId,
      cookieHash: hashSessionCookie(cCorrupt),
      apiSessionId: randomUUID(),
      accessToken: "access-c",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 300_000),
      refreshToken: "rt_c",
      now: BASE_TIME,
    });
    await pool.query("UPDATE bff.sessions SET access_token_enc = '\\x010203' WHERE id = $1", [
      corruptId,
    ]);
    const rCorrupt = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, {
        cookie: `${SESSION_COOKIE_NAME}=${cCorrupt}`,
      }),
    );
    expect(rCorrupt.status).toBe(204);
    expect(rCorrupt.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);
    expect(recorded).toHaveLength(0);
  });

  it("TC-100 từ chối Origin sai, đuôi giả, thiếu hoặc null trên mọi route với 403 và không gọi API", async () => {
    const badOrigins: Array<{ label: string; value?: string }> = [
      { label: "sai origin", value: "https://evil.test" },
      { label: "đuôi giả", value: "https://learnops.test.evil.test" },
      { label: "thiếu origin", value: undefined },
      { label: "origin null", value: "null" },
    ];

    for (const route of ALL_ROUTES) {
      for (const bad of badOrigins) {
        const headers: Record<string, string> = { "accept-language": "en" };
        if (bad.value !== undefined) {
          headers.origin = bad.value;
        } else {
          // Ghi đè header mặc định bằng Headers khi không gửi Origin.
          const req = new Request(`${APP_ORIGIN}${route.path}`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "accept-language": "en",
            },
            body: "{}",
          });
          const res = await route.mod.POST(req);
          const json = (await res.json()) as { status: number; code: string; title: string };
          expect(res.status, `${route.name} - ${bad.label}`).toBe(403);
          expect(res.headers.get("cache-control")).toBe("no-store");
          if (route.noReferrer) {
            expect(res.headers.get("referrer-policy")).toBe("no-referrer");
          }
          expect(json.code).toBe("origin_rejected");
          expect(json.title).toBe("Invalid request origin");
          continue;
        }

        const res = await route.mod.POST(makePostRequest(route.path, {}, headers));
        const json = (await res.json()) as { status: number; code: string; title: string };
        expect(res.status, `${route.name} - ${bad.label}`).toBe(403);
        expect(res.headers.get("cache-control")).toBe("no-store");
        if (route.noReferrer) {
          expect(res.headers.get("referrer-policy")).toBe("no-referrer");
        }
        expect(json.code).toBe("origin_rejected");
        expect(json.title).toBe("Invalid request origin");
      }
    }

    expect(recorded).toHaveLength(0);
  });

  it("TC-102 gửi đúng IP thật và User-Agent header sang API, bỏ qua userAgent giả trong body", async () => {
    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(sampleApiLoginPayload()));
    };

    const resLogin = await loginRoute.POST(
      makePostRequest(
        "/bff/auth/login",
        {
          email: "loc@example.com",
          password: "secret",
          userAgent: "FakeBodyAgent/9.9",
        },
        {
          "user-agent": "RealHeaderBrowser/2.0",
          "x-forwarded-for": "9.9.9.9, 203.0.113.42",
        },
      ),
    );
    expect(resLogin.status).toBe(200);
    expect(recorded[0]!.headers["x-learnops-client-ip"]).toBe("203.0.113.42");
    expect(JSON.parse(recorded[0]!.bodyText).userAgent).toBe("RealHeaderBrowser/2.0");

    apiHandler = (_req, res) => {
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify(sampleApiLoginPayload()));
    };
    const resComplete = await signupCompleteRoute.POST(
      makePostRequest(
        "/bff/auth/signup/complete",
        {
          linkToken: "sg_tok",
          password: "new-password-123",
          userAgent: "SpoofedAgent/1.0",
        },
        {
          "user-agent": "RealSignupBrowser/3.0",
          "x-forwarded-for": "1.2.3.4, ::ffff:198.51.100.7",
        },
      ),
    );
    expect(resComplete.status).toBe(201);
    expect(recorded[1]!.headers["x-learnops-client-ip"]).toBe(normalizeIp("::ffff:198.51.100.7"));
    expect(JSON.parse(recorded[1]!.bodyText).userAgent).toBe("RealSignupBrowser/3.0");
  });

  it("body lạ, Content-Length nói dối, quá 16 KB, token link xấu và trường lạ ở route handler", async () => {
    // 1. Body không phải JSON / là mảng / sai Content-Type -> 400 (kiểm cả vi và en).
    const rText = await loginRoute.POST(
      new Request(`${APP_ORIGIN}/bff/auth/login`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "text/plain", "accept-language": "vi" },
        body: '{"email":"loc@example.com"}',
      }),
    );
    expect(rText.status).toBe(400);
    expect((await rText.json()).code).toBe("validation_failed");

    const rArr = await loginRoute.POST(
      makePostRequest("/bff/auth/login", ["not-an-object"], { "accept-language": "en" }),
    );
    expect(rArr.status).toBe(400);
    const jArr = (await rArr.json()) as { code: string; title: string };
    expect(jArr.code).toBe("validation_failed");
    expect(jArr.title).toBe("Invalid data");

    // 2. signup/link từ chối token rỗng, ".", "..", chứa "/".
    for (const badToken of ["", "   ", ".", "..", "a/b", "a\\b"]) {
      const rBad = await signupLinkRoute.POST(
        makePostRequest("/bff/auth/signup/link", { token: badToken }),
      );
      expect(rBad.status).toBe(400);
      expect((await rBad.json()).code).toBe("validation_failed");
    }
    expect(recorded).toHaveLength(0);

    // 3. Quá 16 KB kèm Content-Length nói dối -> 413, không gọi API.
    const overBytes = buildExactJsonBytes(16_385, '{"email":"', '","password":"p"}');
    const rOver = await loginRoute.POST(
      makeStreamPostRequest("/bff/auth/login", overBytes, {
        "content-length": "10",
        "accept-language": "en",
      }),
    );
    expect(rOver.status).toBe(413);
    const jOver = (await rOver.json()) as { code: string; title: string };
    expect(jOver.code).toBe("payload_too_large");
    expect(jOver.title).toBe("Content is too large");
    expect(recorded).toHaveLength(0);

    // 4. Đúng 16.384 byte -> vẫn chuyển sang API bình thường.
    apiHandler = (_req, res) => {
      res.writeHead(400, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 400, code: "validation_failed", title: "Dữ liệu không hợp lệ" }));
    };
    const exactBytes = buildExactJsonBytes(16_384, '{"email":"', '","password":"p"}');
    const rExact = await loginRoute.POST(
      makeStreamPostRequest("/bff/auth/login", exactBytes),
    );
    expect(rExact.status).toBe(400);
    expect(recorded).toHaveLength(1);
  });

  it("chuyển nguyên các mã lỗi spec (400, 401, 403, 409, 410, 423, 429), Retry-After, Accept-Language và bỏ trường lạ", async () => {
    const cases = [
      { status: 400, code: "invalid_code", attemptsLeft: 2 },
      { status: 401, code: "invalid_credentials", turnstileRequired: true },
      { status: 403, code: "turnstile_required" },
      { status: 409, code: "already_registered" },
      { status: 410, code: "link_expired" },
      { status: 423, code: "locked", retryAfterSeconds: 900 },
      { status: 429, code: "rate_limited", retryAfterSeconds: 37, retryAfterHeader: "37" },
    ];

    for (const c of cases) {
      recorded = [];
      apiHandler = (_req, res) => {
        const headers: Record<string, string> = { "content-type": "application/problem+json" };
        if (c.retryAfterHeader) {
          headers["Retry-After"] = c.retryAfterHeader;
        }
        res.writeHead(c.status, headers);
        res.end(
          JSON.stringify({
            title: `title-${c.code}`,
            status: c.status,
            code: c.code,
            detail: `detail-${c.code}`,
            errors: { field: ["err"] },
            ...(c.attemptsLeft !== undefined ? { attemptsLeft: c.attemptsLeft } : {}),
            ...(c.retryAfterSeconds !== undefined ? { retryAfterSeconds: c.retryAfterSeconds } : {}),
            ...(c.turnstileRequired !== undefined ? { turnstileRequired: c.turnstileRequired } : {}),
            traceId: `trace-${c.code}`,
            secretInternalField: "khong-duoc-chuyen",
          }),
        );
      };

      const res = await loginRoute.POST(
        makePostRequest(
          "/bff/auth/login",
          { email: "loc@example.com", password: "wrong" },
          { "accept-language": "en-US,en;q=0.9" },
        ),
      );
      const body = (await res.json()) as Record<string, unknown>;
      expect(res.status).toBe(c.status);
      expect(res.headers.get("cache-control")).toBe("no-store");
      if (c.retryAfterHeader) {
        expect(res.headers.get("retry-after")).toBe(c.retryAfterHeader);
      }
      expect(body.code).toBe(c.code);
      expect(body.title).toBe(`title-${c.code}`);
      expect(body.detail).toBe(`detail-${c.code}`);
      expect(body.traceId).toBe(`trace-${c.code}`);
      expect(body.secretInternalField).toBeUndefined();
      expect(recorded[0]!.headers["accept-language"]).toBe("en-US,en;q=0.9");
    }
  });

  it("TC-153 API tắt, quá giờ (cả khi treo body), 307 redirect, internal_key_invalid, 200 thiếu trường -> 503; 500 giữ mã gốc", async () => {
    // 1. API 401 internal_key_invalid -> 503 api_unavailable (vi & en), không cookie.
    apiHandler = (_req, res) => {
      res.writeHead(401, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 401, code: "internal_key_invalid", title: "Sai khóa" }));
    };
    const rKey = await loginRoute.POST(
      makePostRequest(
        "/bff/auth/login",
        { email: "loc@example.com", password: "pw" },
        { "accept-language": "vi" },
      ),
    );
    expect(rKey.status).toBe(503);
    expect(rKey.headers.get("set-cookie")).toBeNull();
    expect((await rKey.json()).code).toBe("api_unavailable");

    // 2. API 307 redirect -> 503, đích redirect không nhận request.
    apiHandler = (_req, res) => {
      res.writeHead(307, { Location: `${targetBaseUrl}/leak` });
      res.end();
    };
    const rRedir = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(rRedir.status).toBe(503);
    expect(rRedir.headers.get("set-cookie")).toBeNull();
    expect(targetHitCount).toBe(0);

    // 3. API 502 HTML -> 503.
    apiHandler = (_req, res) => {
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html>Bad Gateway</html>");
    };
    const r502 = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(r502.status).toBe(503);
    expect(r502.headers.get("set-cookie")).toBeNull();

    // 4. API 200 thiếu trường -> 503, không cookie, không ghi DB (login, signup, link, verify-code).
    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ accessToken: "only-token" }));
    };
    const rBadLogin = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(rBadLogin.status).toBe(503);
    expect(rBadLogin.headers.get("set-cookie")).toBeNull();
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);

    apiHandler = (_req, res) => {
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ codeExpiresAt: "2026-12-26T10:15:00Z" }));
    };
    const rBadSignup = await signupRoute.POST(
      makePostRequest("/bff/auth/signup", { email: "loc@example.com", language: "vi" }),
    );
    expect(rBadSignup.status).toBe(503);

    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ email: "lo***@example.com" }));
    };
    const rBadLink = await signupLinkRoute.POST(
      makePostRequest("/bff/auth/signup/link", { token: "sg_ok" }),
    );
    expect(rBadLink.status).toBe(503);

    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ completionToken: "ct_ok" }));
    };
    const rBadVerify = await signupVerifyCodeRoute.POST(
      makePostRequest("/bff/auth/signup/verify-code", { email: "loc@example.com", code: "123456" }),
    );
    expect(rBadVerify.status).toBe(503);

    // 5. API 500 Problem Details hợp lệ -> giữ nguyên mã 500, không cookie, có log.
    apiHandler = (_req, res) => {
      res.writeHead(500, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 500, code: "internal_error", title: "Lỗi máy chủ" }));
    };
    const r500 = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(r500.status).toBe(500);
    expect(r500.headers.get("set-cookie")).toBeNull();
    expect((await r500.json()).code).toBe("internal_error");

    // 6. API treo body sau khi gửi header 200 -> timeout -> 503.
    configureRuntime({ timeoutMs: 120 });
    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"partial":');
      // Cố ý không gọi res.end() để kiểm timeout ở bước đọc body.
    };
    const rTimeout = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(rTimeout.status).toBe(503);
    expect(rTimeout.headers.get("set-cookie")).toBeNull();

    // 7. API tắt hẳn (cổng không lắng nghe) -> 503.
    const deadServer = await listen((_req, res) => res.end());
    const deadUrl = deadServer.baseUrl;
    await closeServer(deadServer.server);
    configureRuntime({ apiBaseUrl: deadUrl, timeoutMs: 1_000 });
    const rDown = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "pw" }),
    );
    expect(rDown.status).toBe(503);
    expect(rDown.headers.get("set-cookie")).toBeNull();
    expect(logEntries.length).toBeGreaterThanOrEqual(7);
  });

  it("ghi DB lỗi sau khi API tạo phiên thì gọi API thu hồi phiên vừa tạo, trả 503 và không đặt cookie", async () => {
    const payload = sampleApiLoginPayload();
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login" || req.url === "/api/auth/signup/complete") {
        res.writeHead(req.url === "/api/auth/login" ? 200 : 201, {
          "content-type": "application/json",
        });
        res.end(JSON.stringify(payload));
        return;
      }
      if (req.url === "/api/auth/logout") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const failingStore: BffSessionStore = {
      ...baseStore,
      async createSession() {
        throw new Error("db write failed");
      },
    };
    configureRuntime({ store: failingStore });

    const rLogin = await loginRoute.POST(
      makePostRequest("/bff/auth/login", { email: "loc@example.com", password: "secret" }),
    );
    expect(rLogin.status).toBe(503);
    expect(rLogin.headers.get("set-cookie")).toBeNull();
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/login", "/api/auth/logout"]);
    expect(recorded[1]!.headers.authorization).toBe(`Bearer ${payload.accessToken}`);

    recorded = [];
    const rComplete = await signupCompleteRoute.POST(
      makePostRequest("/bff/auth/signup/complete", {
        linkToken: "sg_tok",
        password: "secret-password-1",
      }),
    );
    expect(rComplete.status).toBe(503);
    expect(rComplete.headers.get("set-cookie")).toBeNull();
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/signup/complete", "/api/auth/logout"]);
    expect(recorded[1]!.headers.authorization).toBe(`Bearer ${payload.accessToken}`);
  });

  it("đăng nhập khi đang có phiên cũ sinh cookie mới khác cookie cũ, thu hồi và xóa phiên cũ (kể cả khi thu hồi cũ lỗi)", async () => {
    const oldCookie = generateSessionCookie();
    const oldId = randomUUID();
    await baseStore.createSession({
      id: oldId,
      cookieHash: hashSessionCookie(oldCookie),
      apiSessionId: randomUUID(),
      accessToken: "access-old-session",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 300_000),
      refreshToken: "rt_old_session",
      now: BASE_TIME,
    });

    const newPayload = sampleApiLoginPayload({
      sessionId: randomUUID(),
      accessToken: "access-new-session",
      refreshToken: "rt_new_session",
    });
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(newPayload));
        return;
      }
      if (req.url === "/api/auth/logout") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const res1 = await loginRoute.POST(
      makePostRequest(
        "/bff/auth/login",
        { email: "loc@example.com", password: "secret" },
        { cookie: `${SESSION_COOKIE_NAME}=${oldCookie}` },
      ),
    );
    expect(res1.status).toBe(200);
    const newCookie = readSessionCookieFromHeader(res1.headers.get("set-cookie")!.split(";")[0])!;
    expect(newCookie).not.toBe(oldCookie);
    expect(recorded.map((r) => r.url)).toEqual(["/api/auth/login", "/api/auth/logout"]);
    expect(recorded[1]!.headers.authorization).toBe("Bearer access-old-session");
    expect(await baseStore.findById(oldId)).toEqual({ status: "missing" });
    expect((await baseStore.findByCookieHash(hashSessionCookie(newCookie))).status).toBe("ok");

    // Nếu thu hồi phiên cũ ở API thất bại (500), đăng nhập mới vẫn 200 với cookie mới và có log cảnh báo.
    recorded = [];
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify(
            sampleApiLoginPayload({
              sessionId: randomUUID(),
              accessToken: "access-third-session",
              refreshToken: "rt_third_session",
            }),
          ),
        );
        return;
      }
      res.writeHead(500);
      res.end();
    };
    const res2 = await loginRoute.POST(
      makePostRequest(
        "/bff/auth/login",
        { email: "loc@example.com", password: "secret" },
        { cookie: `${SESSION_COOKIE_NAME}=${newCookie}` },
      ),
    );
    expect(res2.status).toBe(200);
    const thirdCookie = readSessionCookieFromHeader(res2.headers.get("set-cookie")!.split(";")[0])!;
    expect(thirdCookie).not.toBe(newCookie);
    expect(logEntries.some((e) => e.level === "warn")).toBe(true);
  });

  it("đăng nhập khi phiên cũ có access token hết hạn: làm mới rồi mới thu hồi, API không còn phiên cũ", async () => {
    const oldCookie = generateSessionCookie();
    await baseStore.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(oldCookie),
      apiSessionId: randomUUID(),
      accessToken: "access-old-expired",
      accessExpiresAt: new Date(BASE_TIME.getTime() - 1_000),
      refreshToken: "rt_old",
      now: BASE_TIME,
    });
    const revoked: string[] = [];
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(sampleApiLoginPayload()));
        return;
      }
      if (req.url === "/api/auth/refresh") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            sessionId: randomUUID(),
            accessToken: "access-old-renewed",
            accessTokenExpiresAt: "2026-12-26T10:05:00.000Z",
            refreshToken: "rt_old_2",
            refreshTokenExpiresAt: "2027-01-02T10:00:00.000Z",
          }),
        );
        return;
      }
      if (req.headers.authorization === "Bearer access-old-renewed") {
        revoked.push(req.url ?? "");
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(401, { "content-type": "application/problem+json" });
      res.end('{"status":401,"code":"unauthenticated"}');
    };

    const res = await loginRoute.POST(
      makePostRequest(
        "/bff/auth/login",
        { email: "loc@example.com", password: "secret" },
        { cookie: `${SESSION_COOKIE_NAME}=${oldCookie}` },
      ),
    );

    expect(res.status).toBe(200);
    expect(revoked).toEqual(["/api/auth/logout"]);
    expect((await baseStore.findByCookieHash(hashSessionCookie(oldCookie))).status).toBe("missing");
  });

  it("đăng xuất khi API từ chối access token còn hạn: làm mới một lần rồi thu hồi lại", async () => {
    const cookie = generateSessionCookie();
    await baseStore.createSession({
      id: randomUUID(),
      cookieHash: hashSessionCookie(cookie),
      apiSessionId: randomUUID(),
      accessToken: "access-rejected",
      accessExpiresAt: new Date(BASE_TIME.getTime() + 300_000),
      refreshToken: "rt_1",
      now: BASE_TIME,
    });
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/refresh") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            sessionId: randomUUID(),
            accessToken: "access-renewed",
            accessTokenExpiresAt: "2026-12-26T10:05:00.000Z",
            refreshToken: "rt_2",
            refreshTokenExpiresAt: "2027-01-02T10:00:00.000Z",
          }),
        );
        return;
      }
      const accepted = req.headers.authorization === "Bearer access-renewed";
      res.writeHead(accepted ? 204 : 401, { "content-type": "application/problem+json" });
      res.end(accepted ? undefined : '{"status":401,"code":"unauthenticated"}');
    };

    const res = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, { cookie: `${SESSION_COOKIE_NAME}=${cookie}` }),
    );

    expect(res.status).toBe(204);
    expect(recorded.map((r) => r.url)).toEqual([
      "/api/auth/logout",
      "/api/auth/refresh",
      "/api/auth/logout",
    ]);
    expect(recorded[2]!.headers.authorization).toBe("Bearer access-renewed");
    expect((await pool.query("SELECT 1 FROM bff.sessions")).rowCount).toBe(0);
  });

  it("đăng xuất khi không đọc được DB: 503 và giữ cookie để người dùng bấm lại, có log lỗi", async () => {
    configureRuntime({
      store: {
        ...baseStore,
        findByCookieHash: () => Promise.reject(new Error("db down")),
        deleteByCookieHash: () => Promise.reject(new Error("db down")),
      },
    });

    const res = await logoutRoute.POST(
      makePostRequest("/bff/auth/logout", undefined, {
        cookie: `${SESSION_COOKIE_NAME}=${generateSessionCookie()}`,
      }),
    );

    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("api_unavailable");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(logEntries.some((e) => e.level === "error")).toBe(true);
  });

  it("lỗi mật khẩu và sai mã 6 số không ghi email, mật khẩu, mã hay token vào log", async () => {
    apiHandler = (req, res) => {
      if (req.url === "/api/auth/login") {
        res.writeHead(401, { "content-type": "application/problem+json" });
        res.end(
          JSON.stringify({
            title: "Sai email hoặc mật khẩu",
            status: 401,
            code: "invalid_credentials",
            turnstileRequired: true,
          }),
        );
        return;
      }
      if (req.url === "/api/auth/signup/verify-code") {
        res.writeHead(400, { "content-type": "application/problem+json" });
        res.end(
          JSON.stringify({
            title: "Mã không đúng",
            status: 400,
            code: "invalid_code",
            attemptsLeft: 4,
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const rLogin = await loginRoute.POST(
      makePostRequest("/bff/auth/login", {
        email: "victim@learnops.test",
        password: "sai-mat-khau-bi-mat",
      }),
    );
    expect(rLogin.status).toBe(401);

    const rVerify = await signupVerifyCodeRoute.POST(
      makePostRequest("/bff/auth/signup/verify-code", {
        email: "victim@learnops.test",
        code: "482915",
      }),
    );
    expect(rVerify.status).toBe(400);

    assertLogsHaveNoSecrets(logEntries, {
      mustContainTraceId: recorded[0]?.headers["x-correlation-id"] as string,
      secrets: ["victim@learnops.test", "sai-mat-khau-bi-mat", "203.0.113.10"],
      otpCodes: ["482915"],
    });
    assertLogsHaveNoSecrets(logEntries, {
      mustContainTraceId: recorded[1]?.headers["x-correlation-id"] as string,
    });
  });

  it("TC-130 mọi route signup/* và password-reset/* trả Referrer-Policy: no-referrer cả khi lỗi", async () => {
    const emailRoutes = ALL_ROUTES.filter((r) => r.noReferrer);
    for (const route of emailRoutes) {
      const res = await route.mod.POST(
        makePostRequest(route.path, "not-json-object", { origin: "https://evil.test" }),
      );
      expect(res.status).toBe(403);
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });
});
