import "server-only";
import { randomUUID } from "node:crypto";
import { isAbortError, RedirectRejectedError, type ApiTextResponse } from "./api-client";
import { createBffProblemResponse, createJsonResponse, SESSION_COOKIE_MAX_AGE_SECONDS } from "./bff-http";
import { buildForwardHeaders, isPlainObject, parseJsonObject, unavailableResponse, type RequestContext } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import {
  generateSessionCookie,
  hashSessionCookie,
  readSessionCookieFromHeader,
  serializeSessionCookie,
} from "./session-cookie";
import { ensureFreshSession, resolveSessionByCookie } from "./session-refresh";

interface ParsedUser {
  id: string;
  email: string;
  displayName: string;
  uiLanguage: string;
  uiTheme: string;
}

interface ParsedAuthSuccess {
  sessionId: string;
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: ParsedUser;
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseUser(raw: unknown): ParsedUser | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const id = parseNonEmptyString(raw.id);
  const email = parseNonEmptyString(raw.email);
  const displayName = parseNonEmptyString(raw.displayName);
  const uiLanguage = parseNonEmptyString(raw.uiLanguage);
  const uiTheme = parseNonEmptyString(raw.uiTheme);
  if (!id || !email || !displayName || !uiLanguage || !uiTheme) {
    return null;
  }
  return { id, email, displayName, uiLanguage, uiTheme };
}

function parseAuthSuccess(rawText: string): ParsedAuthSuccess | null {
  const data = parseJsonObject(rawText);
  if (!data) {
    return null;
  }
  const sessionId = parseNonEmptyString(data.sessionId);
  const accessToken = parseNonEmptyString(data.accessToken);
  const refreshToken = parseNonEmptyString(data.refreshToken);
  const accessTokenExpiresAt = parseIsoDate(data.accessTokenExpiresAt);
  const refreshTokenExpiresAt = parseIsoDate(data.refreshTokenExpiresAt);
  const user = parseUser(data.user);
  if (!sessionId || !accessToken || !refreshToken || !accessTokenExpiresAt || !refreshTokenExpiresAt || !user) {
    return null;
  }
  return {
    sessionId,
    accessToken,
    accessTokenExpiresAt,
    refreshToken,
    refreshTokenExpiresAt,
    user,
  };
}

async function revokeAtApiBestEffort(
  runtime: BffRuntime,
  ctx: RequestContext,
  accessToken: string,
  reason: "rollback" | "previous_session" | "logout",
): Promise<ApiTextResponse | null> {
  try {
    const res = await runtime.apiClient.fetchText("/api/auth/logout", {
      method: "POST",
      headers: buildForwardHeaders(ctx, false),
      clientIp: ctx.clientIp,
      accessToken,
      correlationId: ctx.traceId,
    });
    if (res.status < 200 || res.status >= 300) {
      runtime.logger.warn("bff_auth_revoke_failed", {
        route: ctx.route,
        traceId: ctx.traceId,
        reason,
        httpStatus: res.status,
      });
    }
    return res;
  } catch (error) {
    const cause =
      error instanceof RedirectRejectedError
        ? "redirect_rejected"
        : isAbortError(error)
          ? "timeout"
          : "network";
    runtime.logger.warn("bff_auth_revoke_failed", {
      route: ctx.route,
      traceId: ctx.traceId,
      reason,
      cause,
    });
    return null;
  }
}

export async function revokeSessionByCookie(
  runtime: BffRuntime,
  ctx: RequestContext,
  rawCookie: string,
  reason: "previous_session" | "logout",
): Promise<string> {
  const deps = {
    store: runtime.store,
    apiClient: runtime.apiClient,
    clock: runtime.clock,
    logger: runtime.logger,
  };
  const meta = { clientIp: ctx.clientIp, correlationId: ctx.traceId };

  // Access token chỉ sống vài phút: phải làm mới trước, nếu không API từ chối lệnh thu hồi.
  const resolved = await resolveSessionByCookie(rawCookie, deps, meta);
  if (resolved.status === "temporary_error") {
    runtime.logger.warn("bff_auth_revoke_refresh_failed", {
      route: ctx.route,
      traceId: ctx.traceId,
      reason,
      cause: resolved.cause,
    });
    return "refresh_failed";
  }
  if (resolved.status === "expired") {
    return resolved.reason;
  }

  let apiRes = await revokeAtApiBestEffort(runtime, ctx, resolved.session.accessToken, reason);
  if (apiRes?.status === 401 && parseJsonObject(apiRes.text)?.code === "unauthenticated") {
    const refreshed = await ensureFreshSession(resolved.session, deps, {
      ...meta,
      forceRefresh: true,
    });
    if (refreshed.status === "ok") {
      apiRes = await revokeAtApiBestEffort(runtime, ctx, refreshed.session.accessToken, reason);
    }
  }
  return apiRes && apiRes.status >= 200 && apiRes.status < 300 ? "revoked" : "api_error";
}

async function revokePreviousSessionQuietly(
  runtime: BffRuntime,
  ctx: RequestContext,
  previousRawCookie: string | null,
): Promise<void> {
  if (!previousRawCookie) {
    return;
  }
  try {
    await revokeSessionByCookie(runtime, ctx, previousRawCookie, "previous_session");
    await runtime.store.deleteByCookieHash(hashSessionCookie(previousRawCookie));
  } catch {
    // Phiên mới đã lưu thành công; lỗi dọn phiên cũ chỉ ghi log để không làm hỏng đăng nhập.
    runtime.logger.warn("bff_auth_previous_session_cleanup_failed", {
      route: ctx.route,
      traceId: ctx.traceId,
    });
  }
}

export async function persistNewSessionAndRespond(
  runtime: BffRuntime,
  ctx: RequestContext,
  status: 200 | 201,
  apiResponse: ApiTextResponse,
  request: Request,
): Promise<Response> {
  const auth = parseAuthSuccess(apiResponse.text);
  if (!auth) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", apiResponse.status);
  }

  const rawCookie = generateSessionCookie();
  const localSessionId = randomUUID();
  try {
    await runtime.store.createSession({
      id: localSessionId,
      cookieHash: hashSessionCookie(rawCookie),
      apiSessionId: auth.sessionId,
      accessToken: auth.accessToken,
      accessExpiresAt: auth.accessTokenExpiresAt,
      refreshToken: auth.refreshToken,
      now: runtime.clock(),
    });
  } catch {
    // API đã tạo phiên nhưng BFF không lưu được -> thu hồi phiên ở API để không treo phiên mồ côi.
    await revokeAtApiBestEffort(runtime, ctx, auth.accessToken, "rollback");
    runtime.logger.error("bff_auth_session_store_failed", {
      route: ctx.route,
      traceId: ctx.traceId,
    });
    return createBffProblemResponse({
      status: 503,
      code: "api_unavailable",
      language: ctx.language,
      traceId: ctx.traceId,
      noReferrer: ctx.noReferrer,
    });
  }

  await revokePreviousSessionQuietly(runtime, ctx, readSessionCookieFromHeader(request.headers.get("cookie")));

  runtime.logger.info("bff_auth_session_created", {
    route: ctx.route,
    traceId: ctx.traceId,
    sessionId: localSessionId,
  });

  // Chỉ trả thông tin user, không bao giờ chuyển token hay sessionId về trình duyệt.
  return createJsonResponse(
    { user: auth.user },
    {
      status,
      setCookie: serializeSessionCookie(rawCookie, SESSION_COOKIE_MAX_AGE_SECONDS),
      noReferrer: ctx.noReferrer,
    },
  );
}
