import "server-only";
import { CLIENT_IP_HEADER, CORRELATION_ID_HEADER, INTERNAL_KEY_HEADER } from "./api-client";
import { createBffProblemResponse } from "./bff-http";
import type { BffErrorCode } from "./bff-messages";
import {
  buildContext,
  forwardApiError,
  parseJsonObject,
  unavailableResponse,
  type RequestContext,
} from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { readSessionCookieFromHeader, serializeClearSessionCookie } from "./session-cookie";
import { ensureFreshSession, resolveSessionByCookie, type EnsureFreshSessionResult } from "./session-refresh";

/** Truyền nguyên luồng file .zip xuất dữ liệu từ API về trình duyệt mà không đệm vào RAM (FR-15, BR-28). */
export async function forwardDataExport(
  request: Request,
  runtime: BffRuntime,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Response> {
  const ctx = buildContext(request, runtime, "api/me/export", false);
  // Link từ trang khác mở được đường GET này kèm cookie, đủ để tiêu mất lượt tải trong ngày của người dùng.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return createBffProblemResponse({ status: 403, code: "origin_rejected", language: ctx.language, traceId: ctx.traceId });
  }
  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  if (!rawCookie) return signedOut(ctx);

  const meta = { clientIp: ctx.clientIp, correlationId: ctx.traceId };
  let session: EnsureFreshSessionResult;
  try {
    session = await resolveSessionByCookie(rawCookie, runtime, meta);
    for (let attempt = 0; ; attempt++) {
      if (session.status === "expired") return signedOut(ctx);
      if (session.status === "temporary_error") return unavailableResponse(runtime, ctx, session.cause);

      const upstream = await fetchExport(fetchImpl, runtime, ctx, session.session.accessToken);
      if (!upstream) return unavailableResponse(runtime, ctx, "network");

      if (upstream.status === 200 && upstream.body) {
        const headers = new Headers();
        headers.set("content-type", upstream.headers.get("content-type") ?? "application/zip");
        const disposition = upstream.headers.get("content-disposition");
        if (disposition) headers.set("content-disposition", disposition);
        headers.set("cache-control", "no-store");
        return new Response(upstream.body, { status: 200, headers });
      }

      const text = await upstream.text();
      if (upstream.status === 401 && parseJsonObject(text)?.code === "unauthenticated") {
        if (attempt > 0) return signedOut(ctx);
        session = await ensureFreshSession(session.session, runtime, { ...meta, forceRefresh: true });
        continue;
      }

      if (upstream.status >= 400) {
        const res = forwardApiError(runtime, ctx, {
          status: upstream.status,
          headers: upstream.headers,
          text,
        });
        const retryAfter = upstream.headers.get("retry-after");
        if (retryAfter && !res.headers.has("retry-after")) {
          res.headers.set("retry-after", retryAfter);
        }
        return res;
      }

      return unavailableResponse(runtime, ctx, "invalid_success_body", upstream.status);
    }
  } catch {
    return unavailableResponse(runtime, ctx, "session_store");
  }
}

async function fetchExport(
  fetchImpl: typeof fetch,
  runtime: BffRuntime,
  ctx: RequestContext,
  accessToken: string,
): Promise<Response | null> {
  const url = `${runtime.config.apiBaseUrl.replace(/\/+$/, "")}/api/me/export`;
  const headers = new Headers({
    accept: "application/zip, application/problem+json",
    authorization: `Bearer ${accessToken}`,
  });
  headers.set(INTERNAL_KEY_HEADER, runtime.config.internalApiKey);
  if (ctx.clientIp) headers.set(CLIENT_IP_HEADER, ctx.clientIp);
  headers.set(CORRELATION_ID_HEADER, ctx.traceId);
  if (ctx.acceptLanguageHeader) headers.set("accept-language", ctx.acceptLanguageHeader);
  // Chỉ giới hạn lúc chờ API trả lời. Tính cả lúc tải thì mạng chậm bị cắt giữa chừng mà vẫn mất lượt của ngày.
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), 30_000);
  try {
    return await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: waiting.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function signedOut(ctx: RequestContext): Response {
  const response = createBffProblemResponse({
    status: 401,
    code: "unauthenticated" as BffErrorCode,
    language: ctx.language,
    traceId: ctx.traceId,
  });
  response.headers.set("set-cookie", serializeClearSessionCookie());
  return response;
}
