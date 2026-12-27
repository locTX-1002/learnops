import "server-only";
import { postAuthFields } from "./auth-request";
import { persistNewSessionAndRespond, revokeSessionByCookie } from "./auth-session";
import { createBffProblemResponse, createNoContentResponse } from "./bff-http";
import { buildContext, rejectIfInvalidOrigin } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { hashSessionCookie, readSessionCookieFromHeader, serializeClearSessionCookie } from "./session-cookie";

export async function handleLogin(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "login",
    fields: ["email", "password", "turnstileToken"],
    successStatus: 200,
    noReferrer: false,
    sendUserAgent: true,
  });
  return called.ok
    ? persistNewSessionAndRespond(runtime, called.ctx, 200, called.response, request)
    : called.response;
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
