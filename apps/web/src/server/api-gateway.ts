import "server-only";
import type { ApiTextResponse } from "./api-client";
import { createBffProblemResponse, createJsonResponse, createNoContentResponse, readJsonObjectBody } from "./bff-http";
import type { BffErrorCode } from "./bff-messages";
import {
  buildContext,
  callApiText,
  forwardApiError,
  parseJsonObject,
  rejectIfInvalidOrigin,
  unavailableResponse,
  type RequestContext,
} from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { readSessionCookieFromHeader, serializeClearSessionCookie } from "./session-cookie";
import { ensureFreshSession, resolveSessionByCookie, type EnsureFreshSessionResult } from "./session-refresh";

/** Chỉ mở API dữ liệu. Các lệnh /api/auth trả token có route riêng, không bao giờ được đi qua đây. */
export const OPEN_RESOURCES = new Set([
  "ai",
  "dashboard",
  "error-logs",
  "homeworks",
  "items",
  "me",
  "notes",
  "review",
  "roadmap-templates",
  "roadmaps",
  "tags",
  "today",
  "trash",
  "weeks",
]);
/** Hai lệnh xác thực cần đăng nhập và chỉ trả 204, không trả token, nên đi qua cổng chung được. */
const OPEN_AUTH_COMMANDS = new Set(["auth/password/change", "auth/reauthenticate"]);
/** Chat, tạo lộ trình và tải dữ liệu có cổng riêng với giới hạn riêng, không được đi vòng qua cổng chung. */
const OPEN_AI_PATHS = new Set(["ai/status", "ai/settings"]);
const SAFE_SEGMENT = /^[A-Za-z0-9-]+$/;
/** Nội dung tối đa 200 KB (TC-172), nhưng JSON có thể phình tới 6 lần vì ký tự phải thoát. API vẫn đếm lại đúng 200 KB. */
const MAX_BODY_BYTES = 6 * 204_800 + 16 * 1024;

/** Cổng chung cho mọi API cần đăng nhập: gắn token ở máy chủ, làm mới một lần khi hết hạn (ADR-0003). */
export async function forwardToApi(request: Request, segments: string[], runtime: BffRuntime): Promise<Response> {
  const resource = segments[0] ?? "";
  const isOpen =
    (OPEN_RESOURCES.has(resource) && !hasOwnGateway(segments)) || (request.method === "POST" && OPEN_AUTH_COMMANDS.has(segments.join("/")));
  const ctx = buildContext(request, runtime, `api/${isOpen ? resource : "unknown"}`, false);
  const refuse = (status: number, code: BffErrorCode) =>
    createBffProblemResponse({ status, code, language: ctx.language, traceId: ctx.traceId });

  if (!isOpen || !segments.every((segment) => SAFE_SEGMENT.test(segment))) {
    return refuse(404, "not_found");
  }
  if (request.method !== "GET") {
    const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
    if (rejected) return rejected;
  }
  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  if (!rawCookie) return signedOut(ctx);

  let body: string | undefined;
  // Lệnh không có body (hoàn tác, khôi phục, xóa) thì trình duyệt không gửi Content-Type.
  if (request.method !== "GET" && request.headers.has("content-type")) {
    const read = await readJsonObjectBody(request, MAX_BODY_BYTES);
    if (!read.ok) return refuse(read.status, read.code);
    body = JSON.stringify(read.data);
  }

  const path = `/api/${segments.join("/")}${new URL(request.url).search}`;
  const meta = { clientIp: ctx.clientIp, correlationId: ctx.traceId };
  let session: EnsureFreshSessionResult;
  try {
    session = await resolveSessionByCookie(rawCookie, runtime, meta);
    for (let attempt = 0; ; attempt++) {
      if (session.status === "expired") return signedOut(ctx);
      if (session.status === "temporary_error") return unavailableResponse(runtime, ctx, session.cause);
      const called = await callApiText(runtime, ctx, path, {
        method: request.method,
        body,
        accessToken: session.session.accessToken,
      });
      if (!called.ok) return called.response;
      if (!isUnauthenticated(called.response)) return passOn(runtime, ctx, called.response);
      if (attempt > 0) return signedOut(ctx);
      // API từ chối trước khi xử lý nên gọi lại không làm lệnh chạy hai lần.
      session = await ensureFreshSession(session.session, runtime, { ...meta, forceRefresh: true });
    }
  } catch {
    return unavailableResponse(runtime, ctx, "session_store");
  }
}

function hasOwnGateway(segments: string[]): boolean {
  const path = segments.join("/").toLowerCase();
  return path === "me/export" || (segments[0] === "ai" && !OPEN_AI_PATHS.has(path));
}

function isUnauthenticated({ status, text }: ApiTextResponse): boolean {
  return status === 401 && parseJsonObject(text)?.code === "unauthenticated";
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

function passOn(runtime: BffRuntime, ctx: RequestContext, response: ApiTextResponse): Response {
  if (response.status >= 400) return forwardApiError(runtime, ctx, response);
  if (response.status === 204) return createNoContentResponse();
  const data = parseJsonObject(response.text);
  return data
    ? createJsonResponse(data, { status: response.status })
    : unavailableResponse(runtime, ctx, "invalid_success_body", response.status);
}
