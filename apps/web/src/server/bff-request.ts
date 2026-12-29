import "server-only";
import { randomUUID } from "node:crypto";
import { isAbortError, RedirectRejectedError, type ApiTextResponse } from "./api-client";
import { createBffProblemResponse, createJsonResponse, sanitizeApiErrorResponse } from "./bff-http";
import { resolveAcceptLanguage, type BffLanguage } from "./bff-messages";
import type { BffRuntime } from "./bff-runtime";
import { resolveClientIp } from "./client-ip";
import { checkOrigin } from "./origin-check";

export interface RequestContext {
  route: string;
  traceId: string;
  language: BffLanguage;
  acceptLanguageHeader: string | null;
  clientIp: string | null;
  /** Mã quốc gia do Cloudflare gắn; không nhận X-LearnOps-Country trình duyệt tự gửi (BR-32). */
  country: string | null;
  noReferrer: boolean;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJsonObject(rawText: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function buildContext(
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
    country: request.headers.get("cf-ipcountry")?.trim() || null,
    noReferrer,
  };
}

export function rejectIfInvalidOrigin(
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

export function buildForwardHeaders(ctx: RequestContext, hasJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers["content-type"] = "application/json";
  }
  if (ctx.acceptLanguageHeader) {
    headers["accept-language"] = ctx.acceptLanguageHeader;
  }
  if (ctx.country) {
    headers["x-learnops-country"] = ctx.country;
  }
  return headers;
}

export function unavailableResponse(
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

export async function callApiText(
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

export function forwardApiError(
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
