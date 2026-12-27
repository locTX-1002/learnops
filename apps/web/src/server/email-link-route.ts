import "server-only";
import { readAndPickFields } from "./auth-request";
import { parseNonEmptyString } from "./auth-session";
import { createBffProblemResponse, createJsonResponse } from "./bff-http";
import { buildContext, callApiText, forwardApiError, parseJsonObject, rejectIfInvalidOrigin, unavailableResponse } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";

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

/** Kiểm link trong email, không tiêu thụ link. Token nằm trong body để không lọt vào log truy cập của web. */
export async function checkEmailLink(
  request: Request,
  runtime: BffRuntime,
  flow: "signup" | "password-reset",
): Promise<Response> {
  const ctx = buildContext(request, runtime, `${flow}/link`, true);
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
    `/api/auth/${flow}/links/${encodeURIComponent(picked.data.token)}`,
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

  runtime.logger.info("bff_auth_link_checked", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({ email, expiresAt }, { status: 200, noReferrer: true });
}
