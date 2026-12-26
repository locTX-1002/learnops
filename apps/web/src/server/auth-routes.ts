import "server-only";
import { randomUUID } from "node:crypto";
import { isAbortError, RedirectRejectedError, type ApiTextResponse } from "./api-client";
import {
  createBffProblemResponse,
  createJsonResponse,
  createNoContentResponse,
  pickOptionalStringFields,
  readJsonObjectBody,
  sanitizeApiErrorResponse,
  SESSION_COOKIE_MAX_AGE_SECONDS,
} from "./bff-http";
import { resolveAcceptLanguage, type BffLanguage } from "./bff-messages";
import type { BffRuntime } from "./bff-runtime";
import { resolveClientIp } from "./client-ip";
import { checkOrigin } from "./origin-check";
import {
  generateSessionCookie,
  hashSessionCookie,
  readSessionCookieFromHeader,
  serializeClearSessionCookie,
  serializeSessionCookie,
} from "./session-cookie";
import { ensureFreshSession, resolveSessionByCookie } from "./session-refresh";

interface RequestContext {
  route: string;
  traceId: string;
  language: BffLanguage;
  acceptLanguageHeader: string | null;
  clientIp: string | null;
  noReferrer: boolean;
}

interface ParsedUser {
  id: string;
  email: string;
  displayName?: string;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonObject(rawText: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseUser(raw: unknown): ParsedUser | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const id = parseNonEmptyString(raw.id);
  const email = parseNonEmptyString(raw.email);
  const uiLanguage = parseNonEmptyString(raw.uiLanguage);
  const uiTheme = parseNonEmptyString(raw.uiTheme);
  if (!id || !email || !uiLanguage || !uiTheme) {
    return null;
  }
  if (raw.displayName !== undefined && raw.displayName !== null && typeof raw.displayName !== "string") {
    return null;
  }

  const user: ParsedUser = { id, email, uiLanguage, uiTheme };
  if (typeof raw.displayName === "string") {
    user.displayName = raw.displayName;
  }
  return user;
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

function isSafeLinkToken(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed === "." || trimmed === "..") {
    return false;
  }
  return !/[\\/\0\r\n]/.test(value);
}

function buildContext(
  request: Request,
  runtime: BffRuntime,
  route: string,
  noReferrer: boolean,
): RequestContext {
  const acceptLanguageHeader = request.headers.get("accept-language");
  return {
    route,
    traceId: randomUUID(),
    language: resolveAcceptLanguage(acceptLanguageHeader),
    acceptLanguageHeader,
    clientIp: resolveClientIp({
      forwardedFor: request.headers.get("x-forwarded-for"),
      remoteAddress: null,
      trustedProxyHops: runtime.config.trustedProxyHops,
    }),
    noReferrer,
  };
}

function rejectIfInvalidOrigin(
  request: Request,
  runtime: BffRuntime,
  ctx: RequestContext,
): Response | null {
  const check = checkOrigin(request.headers.get("origin"), runtime.config.appOrigin);
  if (check.ok) {
    return null;
  }
  runtime.logger.warn("bff_auth_origin_rejected", {
    route: ctx.route,
    traceId: ctx.traceId,
  });
  return createBffProblemResponse({
    status: 403,
    code: "origin_rejected",
    language: ctx.language,
    traceId: ctx.traceId,
    noReferrer: ctx.noReferrer,
  });
}

function buildForwardHeaders(ctx: RequestContext, hasJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers["content-type"] = "application/json";
  }
  if (ctx.acceptLanguageHeader) {
    headers["accept-language"] = ctx.acceptLanguageHeader;
  }
  return headers;
}

function unavailableResponse(
  runtime: BffRuntime,
  ctx: RequestContext,
  reason: string,
  httpStatus?: number,
): Response {
  runtime.logger.warn("bff_auth_api_unavailable", {
    route: ctx.route,
    traceId: ctx.traceId,
    reason,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
  });
  return createBffProblemResponse({
    status: 503,
    code: "api_unavailable",
    language: ctx.language,
    traceId: ctx.traceId,
    noReferrer: ctx.noReferrer,
  });
}

async function callApiText(
  runtime: BffRuntime,
  ctx: RequestContext,
  path: string,
  init: { method: string; body?: string; accessToken?: string },
): Promise<{ ok: true; response: ApiTextResponse } | { ok: false; response: Response }> {
  try {
    const response = await runtime.apiClient.fetchText(path, {
      method: init.method,
      headers: buildForwardHeaders(ctx, init.body !== undefined),
      body: init.body,
      clientIp: ctx.clientIp,
      accessToken: init.accessToken,
      correlationId: ctx.traceId,
    });
    return { ok: true, response };
  } catch (error) {
    const cause =
      error instanceof RedirectRejectedError
        ? "redirect_rejected"
        : isAbortError(error)
          ? "timeout"
          : "network";
    return { ok: false, response: unavailableResponse(runtime, ctx, cause) };
  }
}

function forwardApiError(
  runtime: BffRuntime,
  ctx: RequestContext,
  apiResponse: ApiTextResponse,
): Response {
  const sanitized = sanitizeApiErrorResponse(
    apiResponse.status,
    apiResponse.text,
    apiResponse.headers.get("retry-after"),
  );
  if (sanitized.kind === "unavailable") {
    return unavailableResponse(runtime, ctx, sanitized.reason, apiResponse.status);
  }

  const level = sanitized.status >= 500 ? "error" : "info";
  runtime.logger[level]("bff_auth_api_error", {
    route: ctx.route,
    traceId: ctx.traceId,
    httpStatus: sanitized.status,
    code: sanitized.body.code,
  });

  return createJsonResponse(sanitized.body, {
    status: sanitized.status,
    retryAfter: sanitized.retryAfter,
    noReferrer: ctx.noReferrer,
    problemJson: true,
  });
}

async function readAndPickFields<K extends string>(
  request: Request,
  runtime: BffRuntime,
  ctx: RequestContext,
  allowedKeys: readonly K[],
): Promise<{ ok: true; data: Partial<Record<K, string | null>> } | { ok: false; response: Response }> {
  const bodyResult = await readJsonObjectBody(request);
  if (!bodyResult.ok) {
    runtime.logger.info("bff_auth_body_rejected", {
      route: ctx.route,
      traceId: ctx.traceId,
      code: bodyResult.code,
    });
    return {
      ok: false,
      response: createBffProblemResponse({
        status: bodyResult.status,
        code: bodyResult.code,
        language: ctx.language,
        traceId: ctx.traceId,
        noReferrer: ctx.noReferrer,
      }),
    };
  }

  const picked = pickOptionalStringFields(bodyResult.data, allowedKeys);
  if (!picked.ok) {
    runtime.logger.info("bff_auth_body_rejected", {
      route: ctx.route,
      traceId: ctx.traceId,
      code: "validation_failed",
    });
    return {
      ok: false,
      response: createBffProblemResponse({
        status: 400,
        code: "validation_failed",
        language: ctx.language,
        traceId: ctx.traceId,
        noReferrer: ctx.noReferrer,
      }),
    };
  }

  return picked;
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

async function revokeSessionByCookie(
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

async function persistNewSessionAndRespond(
  runtime: BffRuntime,
  ctx: RequestContext,
  status: 200 | 201,
  apiResponse: ApiTextResponse,
  previousRawCookie: string | null,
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

  await revokePreviousSessionQuietly(runtime, ctx, previousRawCookie);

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

export async function handleSignup(request: Request, runtime: BffRuntime): Promise<Response> {
  const ctx = buildContext(request, runtime, "signup", true);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const picked = await readAndPickFields(request, runtime, ctx, [
    "email",
    "turnstileToken",
    "language",
  ] as const);
  if (!picked.ok) {
    return picked.response;
  }

  const called = await callApiText(runtime, ctx, "/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(picked.data),
  });
  if (!called.ok) {
    return called.response;
  }

  if (called.response.status !== 202) {
    return forwardApiError(runtime, ctx, called.response);
  }

  const data = parseJsonObject(called.response.text);
  const codeExpiresAt = parseNonEmptyString(data?.codeExpiresAt);
  const resendAvailableAt = parseNonEmptyString(data?.resendAvailableAt);
  if (!codeExpiresAt || !resendAvailableAt) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", 202);
  }

  runtime.logger.info("bff_auth_signup_requested", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse(
    { codeExpiresAt, resendAvailableAt },
    { status: 202, noReferrer: true },
  );
}

export async function handleSignupLink(request: Request, runtime: BffRuntime): Promise<Response> {
  const ctx = buildContext(request, runtime, "signup/link", true);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const picked = await readAndPickFields(request, runtime, ctx, ["token"] as const);
  if (!picked.ok) {
    return picked.response;
  }

  if (!isSafeLinkToken(picked.data.token)) {
    runtime.logger.info("bff_auth_body_rejected", {
      route: ctx.route,
      traceId: ctx.traceId,
      code: "validation_failed",
    });
    return createBffProblemResponse({
      status: 400,
      code: "validation_failed",
      language: ctx.language,
      traceId: ctx.traceId,
      noReferrer: true,
    });
  }

  const called = await callApiText(
    runtime,
    ctx,
    `/api/auth/signup/links/${encodeURIComponent(picked.data.token)}`,
    { method: "GET" },
  );
  if (!called.ok) {
    return called.response;
  }

  if (called.response.status !== 200) {
    return forwardApiError(runtime, ctx, called.response);
  }

  const data = parseJsonObject(called.response.text);
  const email = parseNonEmptyString(data?.email);
  const expiresAt = parseNonEmptyString(data?.expiresAt);
  if (!email || !expiresAt) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", 200);
  }

  runtime.logger.info("bff_auth_signup_link_checked", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({ email, expiresAt }, { status: 200, noReferrer: true });
}

export async function handleSignupVerifyCode(
  request: Request,
  runtime: BffRuntime,
): Promise<Response> {
  const ctx = buildContext(request, runtime, "signup/verify-code", true);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const picked = await readAndPickFields(request, runtime, ctx, ["email", "code"] as const);
  if (!picked.ok) {
    return picked.response;
  }

  const called = await callApiText(runtime, ctx, "/api/auth/signup/verify-code", {
    method: "POST",
    body: JSON.stringify(picked.data),
  });
  if (!called.ok) {
    return called.response;
  }

  if (called.response.status !== 200) {
    return forwardApiError(runtime, ctx, called.response);
  }

  const data = parseJsonObject(called.response.text);
  const completionToken = parseNonEmptyString(data?.completionToken);
  const expiresAt = parseNonEmptyString(data?.expiresAt);
  if (!completionToken || !expiresAt) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", 200);
  }

  runtime.logger.info("bff_auth_signup_code_verified", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({ completionToken, expiresAt }, { status: 200, noReferrer: true });
}

export async function handleSignupComplete(
  request: Request,
  runtime: BffRuntime,
): Promise<Response> {
  const ctx = buildContext(request, runtime, "signup/complete", true);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const picked = await readAndPickFields(request, runtime, ctx, [
    "linkToken",
    "completionToken",
    "displayName",
    "password",
  ] as const);
  if (!picked.ok) {
    return picked.response;
  }

  // Luôn lấy User-Agent từ header trình duyệt để chống giả mạo từ body.
  const payload = {
    ...picked.data,
    userAgent: request.headers.get("user-agent") ?? null,
  };
  const called = await callApiText(runtime, ctx, "/api/auth/signup/complete", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!called.ok) {
    return called.response;
  }

  if (called.response.status !== 201) {
    return forwardApiError(runtime, ctx, called.response);
  }

  const previousRawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  return persistNewSessionAndRespond(runtime, ctx, 201, called.response, previousRawCookie);
}

export async function handleLogin(request: Request, runtime: BffRuntime): Promise<Response> {
  const ctx = buildContext(request, runtime, "login", false);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const picked = await readAndPickFields(request, runtime, ctx, [
    "email",
    "password",
    "turnstileToken",
  ] as const);
  if (!picked.ok) {
    return picked.response;
  }

  // Luôn lấy User-Agent từ header trình duyệt để chống giả mạo từ body.
  const payload = {
    ...picked.data,
    userAgent: request.headers.get("user-agent") ?? null,
  };
  const called = await callApiText(runtime, ctx, "/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!called.ok) {
    return called.response;
  }

  if (called.response.status !== 200) {
    return forwardApiError(runtime, ctx, called.response);
  }

  const previousRawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  return persistNewSessionAndRespond(runtime, ctx, 200, called.response, previousRawCookie);
}

export async function handleLogout(request: Request, runtime: BffRuntime): Promise<Response> {
  const ctx = buildContext(request, runtime, "logout", false);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return rejected;
  }

  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  if (!rawCookie) {
    runtime.logger.info("bff_auth_logout", {
      route: ctx.route,
      traceId: ctx.traceId,
      outcome: "no_cookie",
    });
    return createNoContentResponse({ setCookie: serializeClearSessionCookie() });
  }

  let outcome: string;
  try {
    outcome = await revokeSessionByCookie(runtime, ctx, rawCookie, "logout");
    await runtime.store.deleteByCookieHash(hashSessionCookie(rawCookie));
  } catch {
    // Không đọc/xóa được dòng phiên thì chưa thể nói là đã đăng xuất: giữ cookie để bấm lại.
    runtime.logger.error("bff_auth_logout_store_failed", {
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

  runtime.logger.info("bff_auth_logout", {
    route: ctx.route,
    traceId: ctx.traceId,
    outcome,
  });
  return createNoContentResponse({ setCookie: serializeClearSessionCookie() });
}
