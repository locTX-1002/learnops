import "server-only";
import { postAuthFields } from "./auth-request";
import { persistNewSessionAndRespond } from "./auth-session";
import { createJsonResponse } from "./bff-http";
import type { BffRuntime } from "./bff-runtime";
import { checkEmailLink } from "./email-link-route";

export async function handlePasswordReset(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "password-reset",
    fields: ["email", "turnstileToken"],
    successStatus: 202,
    noReferrer: true,
  });
  if (!called.ok) {
    return called.response;
  }

  const { ctx } = called;
  runtime.logger.info("bff_auth_password_reset_requested", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({}, { status: 202, noReferrer: true });
}

export function handlePasswordResetLink(request: Request, runtime: BffRuntime): Promise<Response> {
  return checkEmailLink(request, runtime, "password-reset");
}

export async function handlePasswordResetComplete(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "password-reset/complete",
    fields: ["token", "password"],
    successStatus: 200,
    noReferrer: true,
    sendUserAgent: true,
  });
  return called.ok
    ? persistNewSessionAndRespond(runtime, called.ctx, 200, called.response, request)
    : called.response;
}
