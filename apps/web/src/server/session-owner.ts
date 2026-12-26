import "server-only";
import { createBffProblemResponse, createJsonResponse } from "./bff-http";
import { buildContext, parseJsonObject, unavailableResponse } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { hashSessionCookie, readSessionCookieFromHeader } from "./session-cookie";

/**
 * Cho trình duyệt biết phiên này của tài khoản nào, để nháp của người này không lẫn sang người khác (BR-43).
 * Không gọi API, nên lúc API đang ngủ vẫn mở được nháp. Token lấy từ kho phiên của chính BFF nên không cần kiểm chữ ký.
 */
export async function handleSessionOwner(request: Request, runtime: BffRuntime): Promise<Response> {
  const ctx = buildContext(request, runtime, "session", false);
  const rawCookie = readSessionCookieFromHeader(request.headers.get("cookie"));
  try {
    const lookup = rawCookie ? await runtime.store.findByCookieHash(hashSessionCookie(rawCookie)) : null;
    const userId = lookup?.status === "ok" ? tokenSubject(lookup.session.accessToken) : null;
    if (userId) return createJsonResponse({ userId }, { status: 200 });
  } catch {
    return unavailableResponse(runtime, ctx, "session_store");
  }
  return createBffProblemResponse({
    status: 401,
    code: "unauthenticated",
    language: ctx.language,
    traceId: ctx.traceId,
  });
}

function tokenSubject(token: string): string | null {
  const payload = parseJsonObject(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
  return typeof payload?.sub === "string" ? payload.sub : null;
}
