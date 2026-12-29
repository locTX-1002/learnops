import "server-only";
import { CLIENT_IP_HEADER, CORRELATION_ID_HEADER, INTERNAL_KEY_HEADER } from "./api-client";
import { createBffProblemResponse, createJsonResponse, readJsonObjectBody } from "./bff-http";
import type { BffErrorCode } from "./bff-messages";
import {
  buildContext,
  forwardApiError,
  parseJsonObject,
  rejectIfInvalidOrigin,
  unavailableResponse,
  type RequestContext,
} from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { readSessionCookieFromHeader, serializeClearSessionCookie } from "./session-cookie";
import { ensureFreshSession, resolveSessionByCookie, type EnsureFreshSessionResult } from "./session-refresh";

/** Chỉ mở các route AI được khai báo tường minh. */
export const OPEN_AI_ROUTES = new Set(["chat/stream", "quiz/generate"]);

/** Trần body cho request AI (kể cả ghi chú dài hoặc đoạn code + ngữ cảnh bài học). */
const MAX_AI_BODY_BYTES = 256 * 1024;
const STREAM_TIMEOUT_MS = 90_000;

/**
 * Cổng streaming riêng cho AI (SSE `text/event-stream`).
 * Không buffer body để người dùng nhận từng token ngay khi LLM sinh ra; hủy ở trình duyệt sẽ hủy luôn upstream.
 */
export async function forwardAiStream(
  request: Request,
  segments: string[],
  runtime: BffRuntime,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Response> {
  const routeKey = segments.join("/");
  const isOpen = request.method === "POST" && OPEN_AI_ROUTES.has(routeKey);
  const ctx = buildContext(request, runtime, `ai/${isOpen ? routeKey : "unknown"}`, false);
  const refuse = (status: number, code: BffErrorCode) =>
    createBffProblemResponse({ status, code, language: ctx.language, traceId: ctx.traceId });

  if (!isOpen) {
    return refuse(404, "not_found");
  }

  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) return rejected;

  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  if (!rawCookie) return signedOut(ctx);

  const read = await readJsonObjectBody(request, MAX_AI_BODY_BYTES);
  if (!read.ok) return refuse(read.status, read.code);
  const body = JSON.stringify(read.data);

  const targetUrl = `${runtime.config.apiBaseUrl.replace(/\/+$/, "")}/api/ai/${routeKey}`;
  const meta = { clientIp: ctx.clientIp, correlationId: ctx.traceId };
  let session: EnsureFreshSessionResult;
  try {
    session = await resolveSessionByCookie(rawCookie, runtime, meta);
    for (let attempt = 0; ; attempt++) {
      if (session.status === "expired") return signedOut(ctx);
      if (session.status === "temporary_error") return unavailableResponse(runtime, ctx, session.cause);

      const upstream = await callUpstreamStream(
        fetchImpl,
        targetUrl,
        runtime,
        ctx,
        body,
        session.session.accessToken,
        request.signal,
        request.headers,
      );
      if (!upstream.ok) return unavailableResponse(runtime, ctx, upstream.cause);

      const res = upstream.response;
      const contentType = res.headers.get("content-type") ?? "";
      if (res.status === 200 && contentType.toLowerCase().startsWith("text/event-stream") && res.body) {
        return new Response(wrapSseStream(res.body, upstream.cleanup), {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
            "x-correlation-id": ctx.traceId,
          },
        });
      }

      upstream.cleanup();
      const text = await res.text();
      if (res.status === 401 && parseJsonObject(text)?.code === "unauthenticated") {
        if (attempt > 0) return signedOut(ctx);
        session = await ensureFreshSession(session.session, runtime, { ...meta, forceRefresh: true });
        continue;
      }

      if (res.status >= 400) {
        return forwardApiError(runtime, ctx, { status: res.status, headers: res.headers, text });
      }

      const data = parseJsonObject(text);
      return data
        ? createJsonResponse(data, { status: res.status })
        : unavailableResponse(runtime, ctx, "invalid_success_body", res.status);
    }
  } catch {
    return unavailableResponse(runtime, ctx, "session_store");
  }
}

async function callUpstreamStream(
  fetchImpl: typeof fetch,
  url: string,
  runtime: BffRuntime,
  ctx: RequestContext,
  body: string,
  accessToken: string,
  clientSignal: AbortSignal,
  incomingHeaders: Headers,
): Promise<{ ok: true; response: Response; cleanup: () => void } | { ok: false; cause: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
  const onClientAbort = () => controller.abort();
  const cleanup = () => {
    clearTimeout(timer);
    clientSignal.removeEventListener("abort", onClientAbort);
  };
  if (clientSignal.aborted) {
    cleanup();
    return { ok: false, cause: "client_aborted" };
  }
  clientSignal.addEventListener("abort", onClientAbort, { once: true });

  const headers = new Headers({
    "content-type": "application/json",
    accept: "text/event-stream, application/json",
  });
  headers.set(INTERNAL_KEY_HEADER, runtime.config.internalApiKey);
  if (ctx.clientIp) headers.set(CLIENT_IP_HEADER, ctx.clientIp);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set(CORRELATION_ID_HEADER, ctx.traceId);
  if (ctx.acceptLanguageHeader) headers.set("accept-language", ctx.acceptLanguageHeader);
  const byokKey = incomingHeaders.get("x-learnops-byok-key")?.trim();
  if (byokKey) headers.set("x-learnops-byok-key", byokKey);
  // Chỉ tin header vùng từ Cloudflare biên, không nhận X-LearnOps-Country do client tự gửi (BR-32).
  const country = incomingHeaders.get("cf-ipcountry")?.trim();
  if (country) headers.set("x-learnops-country", country);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      cleanup();
      return { ok: false, cause: "redirect_rejected" };
    }
    return { ok: true, response, cleanup };
  } catch (error) {
    cleanup();
    if (clientSignal.aborted) return { ok: false, cause: "client_aborted" };
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
      return { ok: false, cause: "timeout" };
    }
    return { ok: false, cause: "network" };
  }
}

function wrapSseStream(upstreamBody: ReadableStream<Uint8Array>, cleanup: () => void): ReadableStream<Uint8Array> {
  const reader = upstreamBody.getReader();
  let cleaned = false;
  const finish = () => {
    if (cleaned) return;
    cleaned = true;
    cleanup();
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          finish();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        finish();
        controller.error(error);
      }
    },
    async cancel(reason) {
      finish();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}

function signedOut(ctx: RequestContext): Response {
  const response = createBffProblemResponse({
    status: 401,
    code: "unauthenticated",
    language: ctx.language,
    traceId: ctx.traceId,
  });
  response.headers.set("set-cookie", serializeClearSessionCookie());
  return response;
}
