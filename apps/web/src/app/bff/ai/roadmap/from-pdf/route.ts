import { CLIENT_IP_HEADER, CORRELATION_ID_HEADER, INTERNAL_KEY_HEADER } from "@/server/api-client";
import { createBffProblemResponse, createJsonResponse } from "@/server/bff-http";
import type { BffErrorCode } from "@/server/bff-messages";
import {
  buildContext,
  forwardApiError,
  parseJsonObject,
  rejectIfInvalidOrigin,
  unavailableResponse,
  type RequestContext,
} from "@/server/bff-request";
import { getBffRuntime } from "@/server/bff-runtime";
import { FormTooLargeError, readFormWithin } from "@/server/limited-form";
import { readSessionCookieFromHeader, serializeClearSessionCookie } from "@/server/session-cookie";
import { ensureFreshSession, resolveSessionByCookie, type EnsureFreshSessionResult } from "@/server/session-refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = 15 * 1024 * 1024;
/** Thêm chỗ cho phần khung multipart và các ô chữ đi kèm file. */
const MAX_FORM_BYTES = MAX_PDF_BYTES + 64 * 1024;
const PDF_TIMEOUT_MS = 90_000;

export async function POST(request: Request): Promise<Response> {
  const bff = getBffRuntime();
  const ctx = buildContext(request, bff, "ai/roadmap/from-pdf", false);
  const refuse = (status: number, code: BffErrorCode) =>
    createBffProblemResponse({ status, code, language: ctx.language, traceId: ctx.traceId });

  const rejected = rejectIfInvalidOrigin(request, bff, ctx);
  if (rejected) return rejected;

  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  if (!rawCookie) return signedOut(ctx);

  let formData: FormData;
  try {
    formData = await readFormWithin(request, MAX_FORM_BYTES);
  } catch (error) {
    if (error instanceof FormTooLargeError) return refuse(413, "payload_too_large");
    return refuse(400, "validation_failed");
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return refuse(400, "validation_failed");
  }
  if (file.size > MAX_PDF_BYTES) {
    return refuse(413, "payload_too_large");
  }

  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (
    head.length < 5 ||
    head[0] !== 0x25 ||
    head[1] !== 0x50 ||
    head[2] !== 0x44 ||
    head[3] !== 0x46 ||
    head[4] !== 0x2d
  ) {
    return refuse(400, "validation_failed");
  }

  const targetUrl = `${bff.config.apiBaseUrl.replace(/\/+$/, "")}/api/ai/roadmap/from-pdf`;
  const meta = { clientIp: ctx.clientIp, correlationId: ctx.traceId };
  let session: EnsureFreshSessionResult;
  try {
    session = await resolveSessionByCookie(rawCookie, bff, meta);
    for (let attempt = 0; ; attempt++) {
      if (session.status === "expired") return signedOut(ctx);
      if (session.status === "temporary_error") return unavailableResponse(bff, ctx, session.cause);

      const outbound = new FormData();
      outbound.append("file", file, file.name || "syllabus.pdf");
      for (const field of ["targetWeeks", "locale", "goalNote"] as const) {
        const value = formData.get(field);
        if (typeof value === "string" && value.trim() !== "") {
          outbound.append(field, value.trim());
        }
      }

      const headers = new Headers({ accept: "application/json" });
      headers.set(INTERNAL_KEY_HEADER, bff.config.internalApiKey);
      if (ctx.clientIp) headers.set(CLIENT_IP_HEADER, ctx.clientIp);
      headers.set("Authorization", `Bearer ${session.session.accessToken}`);
      headers.set(CORRELATION_ID_HEADER, ctx.traceId);
      if (ctx.acceptLanguageHeader) headers.set("accept-language", ctx.acceptLanguageHeader);
      if (ctx.country) headers.set("x-learnops-country", ctx.country);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
      const onAbort = () => controller.abort();
      request.signal.addEventListener("abort", onAbort, { once: true });

      let res: Response;
      try {
        res = await fetch(targetUrl, {
          method: "POST",
          headers,
          body: outbound,
          redirect: "manual",
          cache: "no-store",
          signal: controller.signal,
        });
      } catch (error) {
        if (request.signal.aborted) return refuse(499, "validation_failed");
        const cause = error instanceof Error && error.name === "AbortError" ? "timeout" : "network";
        return unavailableResponse(bff, ctx, cause);
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener("abort", onAbort);
      }

      const text = await res.text();
      if (res.status === 401 && parseJsonObject(text)?.code === "unauthenticated") {
        if (attempt > 0) return signedOut(ctx);
        session = await ensureFreshSession(session.session, bff, { ...meta, forceRefresh: true });
        continue;
      }

      if (res.status >= 400) {
        return forwardApiError(bff, ctx, { status: res.status, headers: res.headers, text });
      }

      const data = parseJsonObject(text);
      return data
        ? createJsonResponse(data, { status: res.status })
        : unavailableResponse(bff, ctx, "invalid_success_body", res.status);
    }
  } catch {
    return unavailableResponse(bff, ctx, "session_store");
  }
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
