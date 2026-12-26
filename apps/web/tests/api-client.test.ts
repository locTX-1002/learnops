import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiClient, RedirectRejectedError } from "@/server/api-client";

interface RecordedRequest {
  url: string;
  method: string;
  headers: http.IncomingHttpHeaders;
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

describe("api-client", () => {
  const internalKey = "k".repeat(40);
  let targetRequests: RecordedRequest[] = [];
  let targetServer: http.Server;
  let targetBaseUrl = "";
  let apiServer: http.Server;
  let apiBaseUrl = "";
  let apiHandler: http.RequestListener = (_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  };

  beforeAll(async () => {
    const target = await listen((req, res) => {
      targetRequests.push({
        url: req.url ?? "",
        method: req.method ?? "",
        headers: req.headers,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"leaked":true}');
    });
    targetServer = target.server;
    targetBaseUrl = target.baseUrl;

    const api = await listen((req, res) => apiHandler(req, res));
    apiServer = api.server;
    apiBaseUrl = api.baseUrl;
  });

  afterAll(async () => {
    await closeServer(apiServer);
    await closeServer(targetServer);
  });

  it("gắn khóa nội bộ, IP người dùng và Bearer token đúng chuẩn", async () => {
    let seenHeaders: http.IncomingHttpHeaders = {};
    apiHandler = (req, res) => {
      seenHeaders = req.headers;
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    };

    const client = createApiClient({ apiBaseUrl, internalApiKey: internalKey, timeoutMs: 2_000 });
    const response = await client.fetch("/api/me", {
      clientIp: "203.0.113.9",
      accessToken: "jwt-sample",
      correlationId: "cid-123",
    });

    expect(response.status).toBe(200);
    expect(seenHeaders["x-learnops-internal-key"]).toBe(internalKey);
    expect(seenHeaders["x-learnops-client-ip"]).toBe("203.0.113.9");
    expect(seenHeaders.authorization).toBe("Bearer jwt-sample");
    expect(seenHeaders["x-correlation-id"]).toBe("cid-123");
  });

  it("không đi theo chuyển hướng 302/307 và không gửi khóa nội bộ sang máy khác", async () => {
    targetRequests = [];
    apiHandler = (_req, res) => {
      res.writeHead(307, { Location: `${targetBaseUrl}/steal` });
      res.end();
    };

    const client = createApiClient({ apiBaseUrl, internalApiKey: internalKey, timeoutMs: 2_000 });

    await expect(
      client.fetch("/api/me", { clientIp: "203.0.113.9", accessToken: "jwt-secret" }),
    ).rejects.toBeInstanceOf(RedirectRejectedError);

    const refreshResult = await client.refreshTokens("rt_secret", { clientIp: "203.0.113.9" });
    expect(refreshResult).toEqual({ status: "temporary_error", cause: "redirect_rejected" });
    expect(targetRequests).toHaveLength(0);
  });

  it("hết thời gian chờ thì hủy request và báo lỗi tạm thời timeout", async () => {
    apiHandler = () => {
      // Cố ý treo phản hồi để kiểm AbortController timeout.
    };

    const client = createApiClient({ apiBaseUrl, internalApiKey: internalKey, timeoutMs: 120 });
    const result = await client.refreshTokens("rt_timeout");

    expect(result).toEqual({ status: "temporary_error", cause: "timeout" });
  });

  it("ánh xạ đúng phản hồi 200, 401 expired/reused/internal_key_invalid, 500 và JSON hỏng", async () => {
    const client = createApiClient({ apiBaseUrl, internalApiKey: internalKey, timeoutMs: 2_000 });

    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          sessionId: "7d0b6c2e-1f7a-4a59-9a8e-2b8f0c1d3e44",
          accessToken: "new-access",
          accessTokenExpiresAt: "2026-12-26T10:05:00.000Z",
          refreshToken: "rt_new",
          refreshTokenExpiresAt: "2027-01-02T10:00:00.000Z",
        }),
      );
    };
    const ok = await client.refreshTokens("rt_old");
    expect(ok.status).toBe("ok");
    if (ok.status === "ok") {
      expect(ok.tokens.accessToken).toBe("new-access");
      expect(ok.tokens.refreshToken).toBe("rt_new");
      expect(ok.tokens.accessTokenExpiresAt.toISOString()).toBe("2026-12-26T10:05:00.000Z");
    }

    apiHandler = (_req, res) => {
      res.writeHead(401, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 401, code: "unauthenticated", reason: "expired" }));
    };
    expect(await client.refreshTokens("rt_old")).toEqual({ status: "unauthorized", reason: "expired" });

    apiHandler = (_req, res) => {
      res.writeHead(401, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 401, code: "unauthenticated", reason: "reused" }));
    };
    expect(await client.refreshTokens("rt_old")).toEqual({ status: "unauthorized", reason: "reused" });

    apiHandler = (_req, res) => {
      res.writeHead(401, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ status: 401, code: "internal_key_invalid" }));
    };
    expect(await client.refreshTokens("rt_old")).toEqual({
      status: "temporary_error",
      cause: "internal_key_invalid",
      httpStatus: 401,
    });

    apiHandler = (_req, res) => {
      res.writeHead(500, { "content-type": "application/problem+json" });
      res.end('{"status":500,"code":"internal_error"}');
    };
    expect(await client.refreshTokens("rt_old")).toEqual({
      status: "temporary_error",
      cause: "http_error",
      httpStatus: 500,
    });

    apiHandler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{hong-json");
    };
    expect(await client.refreshTokens("rt_old")).toEqual({
      status: "temporary_error",
      cause: "invalid_response",
    });
  });
});
