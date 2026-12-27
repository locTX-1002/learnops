import "server-only";
import { postAuthFields } from "./auth-request";
import { parseNonEmptyString, persistNewSessionAndRespond } from "./auth-session";
import { createJsonResponse } from "./bff-http";
import { parseJsonObject, unavailableResponse } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";
import { checkEmailLink } from "./email-link-route";

export async function handleSignup(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "signup",
    fields: ["email", "turnstileToken", "language"],
    successStatus: 202,
    noReferrer: true,
  });
  if (!called.ok) {
    return called.response;
  }

  const { ctx, response } = called;
  const data = parseJsonObject(response.text);
  const codeExpiresAt = parseNonEmptyString(data?.codeExpiresAt);
  const resendAvailableAt = parseNonEmptyString(data?.resendAvailableAt);
  if (!codeExpiresAt || !resendAvailableAt) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", 202);
  }

  runtime.logger.info("bff_auth_signup_requested", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({ codeExpiresAt, resendAvailableAt }, { status: 202, noReferrer: true });
}

export function handleSignupLink(request: Request, runtime: BffRuntime): Promise<Response> {
  return checkEmailLink(request, runtime, "signup");
}

export async function handleSignupVerifyCode(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "signup/verify-code",
    fields: ["email", "code"],
    successStatus: 200,
    noReferrer: true,
  });
  if (!called.ok) {
    return called.response;
  }

  const { ctx, response } = called;
  const data = parseJsonObject(response.text);
  const completionToken = parseNonEmptyString(data?.completionToken);
  const expiresAt = parseNonEmptyString(data?.expiresAt);
  if (!completionToken || !expiresAt) {
    return unavailableResponse(runtime, ctx, "invalid_success_body", 200);
  }

  runtime.logger.info("bff_auth_signup_code_verified", { route: ctx.route, traceId: ctx.traceId });
  return createJsonResponse({ completionToken, expiresAt }, { status: 200, noReferrer: true });
}

export async function handleSignupComplete(request: Request, runtime: BffRuntime): Promise<Response> {
  const called = await postAuthFields(request, runtime, {
    route: "signup/complete",
    fields: ["linkToken", "completionToken", "displayName", "password"],
    successStatus: 201,
    noReferrer: true,
    sendUserAgent: true,
  });
  return called.ok
    ? persistNewSessionAndRespond(runtime, called.ctx, 201, called.response, request)
    : called.response;
}
