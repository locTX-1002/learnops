import "server-only";

export const INTERNAL_KEY_HEADER = "X-LearnOps-Internal-Key";
export const CLIENT_IP_HEADER = "X-LearnOps-Client-IP";
export const CORRELATION_ID_HEADER = "X-Correlation-Id";
const DEFAULT_TIMEOUT_MS = 90_000;

export class RedirectRejectedError extends Error {
  constructor() {
    super("API trả về chuyển hướng; BFF từ chối đi theo để tránh rò khóa nội bộ.");
    this.name = "RedirectRejectedError";
  }
}

export interface RefreshedTokens {
  sessionId: string;
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export type RefreshErrorCause =
  | "network"
  | "timeout"
  | "redirect_rejected"
  | "http_error"
  | "invalid_response"
  | "internal_key_invalid";

export type RefreshApiResult =
  | { status: "ok"; tokens: RefreshedTokens }
  | { status: "unauthorized"; reason: "expired" | "reused" }
  | { status: "temporary_error"; cause: RefreshErrorCause; httpStatus?: number };

export interface ApiClientOptions {
  apiBaseUrl: string;
  internalApiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ApiFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  clientIp?: string | null;
  accessToken?: string | null;
  correlationId?: string | null;
}

export interface ApiTextResponse {
  status: number;
  headers: Headers;
  text: string;
}

export interface BffApiClient {
  fetch(path: string, init?: ApiFetchInit): Promise<Response>;
  fetchText(path: string, init?: ApiFetchInit): Promise<ApiTextResponse>;
  refreshTokens(
    refreshToken: string,
    meta?: { clientIp?: string | null; correlationId?: string | null },
  ): Promise<RefreshApiResult>;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string") {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseRefreshTokens(raw: unknown): RefreshedTokens | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const data = raw as Record<string, unknown>;
  const accessTokenExpiresAt = parseIsoDate(data.accessTokenExpiresAt);
  const refreshTokenExpiresAt = parseIsoDate(data.refreshTokenExpiresAt);
  if (
    typeof data.sessionId !== "string" ||
    !data.sessionId ||
    typeof data.accessToken !== "string" ||
    !data.accessToken ||
    typeof data.refreshToken !== "string" ||
    !data.refreshToken ||
    !accessTokenExpiresAt ||
    !refreshTokenExpiresAt
  ) {
    return null;
  }

  return {
    sessionId: data.sessionId,
    accessToken: data.accessToken,
    accessTokenExpiresAt,
    refreshToken: data.refreshToken,
    refreshTokenExpiresAt,
  };
}

function isRedirect(response: Response): boolean {
  return response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400);
}

export function createApiClient(options: ApiClientOptions): BffApiClient {
  const baseUrl = options.apiBaseUrl.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function requestWithTimeout(
    path: string,
    init: ApiFetchInit = {},
  ): Promise<{ response: Response; cleanup: () => void }> {
    if (!path.startsWith("/")) {
      throw new Error("Đường dẫn gọi API phải bắt đầu bằng '/'.");
    }

    const headers = new Headers(init.headers);
    headers.set(INTERNAL_KEY_HEADER, options.internalApiKey);
    if (init.clientIp) {
      headers.set(CLIENT_IP_HEADER, init.clientIp);
    }
    if (init.accessToken) {
      headers.set("Authorization", `Bearer ${init.accessToken}`);
    }
    if (init.correlationId) {
      headers.set(CORRELATION_ID_HEADER, init.correlationId);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const cleanup = () => clearTimeout(timer);

    try {
      // Không theo chuyển hướng để khóa nội bộ và Bearer token không bị chuyển sang máy khác.
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body,
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
      });

      if (isRedirect(response)) {
        cleanup();
        throw new RedirectRejectedError();
      }

      return { response, cleanup };
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  return {
    async fetch(path: string, init: ApiFetchInit = {}): Promise<Response> {
      const { response, cleanup } = await requestWithTimeout(path, init);
      cleanup();
      return response;
    },

    async fetchText(path: string, init: ApiFetchInit = {}): Promise<ApiTextResponse> {
      const { response, cleanup } = await requestWithTimeout(path, init);
      try {
        // Chỉ tắt bộ đếm timeout sau khi đọc xong body để API treo giữa chừng vẫn bị hủy.
        const text = await response.text();
        return {
          status: response.status,
          headers: response.headers,
          text,
        };
      } finally {
        cleanup();
      }
    },

    async refreshTokens(
      refreshToken: string,
      meta: { clientIp?: string | null; correlationId?: string | null } = {},
    ): Promise<RefreshApiResult> {
      let handle: { response: Response; cleanup: () => void };
      try {
        handle = await requestWithTimeout("/api/auth/refresh", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken }),
          clientIp: meta.clientIp,
          correlationId: meta.correlationId,
        });
      } catch (error) {
        if (error instanceof RedirectRejectedError) {
          return { status: "temporary_error", cause: "redirect_rejected" };
        }
        return {
          status: "temporary_error",
          cause: isAbortError(error) ? "timeout" : "network",
        };
      }

      const { response, cleanup } = handle;
      try {
        if (response.status === 200) {
          const payload = (await response.json().catch(() => undefined)) as unknown;
          const tokens = parseRefreshTokens(payload);
          if (!tokens) {
            return { status: "temporary_error", cause: "invalid_response" };
          }
          return { status: "ok", tokens };
        }

        if (response.status === 401) {
          const problem = (await response.json().catch(() => undefined)) as
            | Record<string, unknown>
            | undefined;
          // Lỗi khóa nội bộ là lỗi cấu hình tạm thời, không được xóa phiên của người dùng.
          if (problem?.code === "internal_key_invalid") {
            return {
              status: "temporary_error",
              cause: "internal_key_invalid",
              httpStatus: 401,
            };
          }
          if (problem?.code === "unauthenticated" && problem.reason === "reused") {
            return { status: "unauthorized", reason: "reused" };
          }
          if (problem?.code === "unauthenticated") {
            return { status: "unauthorized", reason: "expired" };
          }
          return { status: "temporary_error", cause: "invalid_response", httpStatus: 401 };
        }

        return {
          status: "temporary_error",
          cause: "http_error",
          httpStatus: response.status,
        };
      } catch (error) {
        return {
          status: "temporary_error",
          cause: isAbortError(error) ? "timeout" : "network",
        };
      } finally {
        cleanup();
      }
    },
  };
}
