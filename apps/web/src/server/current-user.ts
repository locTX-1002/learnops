import "server-only";
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getBffRuntime } from "./bff-runtime";
import { resolveClientIp } from "./client-ip";
import { SESSION_COOKIE_NAME } from "./session-cookie";
import { resolveSessionByCookie } from "./session-refresh";

export type CurrentUser =
  | { status: "ok"; displayName: string }
  | { status: "signed_out" }
  | { status: "unavailable" };

function readDisplayName(text: string): string | null {
  try {
    const { displayName } = JSON.parse(text) as { displayName?: unknown };
    return typeof displayName === "string" ? displayName : null;
  } catch {
    return null;
  }
}

/** Người đang đăng nhập, cho trang render ở máy chủ. Token chỉ dùng trong tiến trình này. */
export async function loadCurrentUser(): Promise<CurrentUser> {
  const rawCookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) return { status: "signed_out" };

  const runtime = getBffRuntime();
  const requestHeaders = await headers();
  const meta = {
    clientIp: resolveClientIp({
      forwardedFor: requestHeaders.get("x-forwarded-for"),
      remoteAddress: null,
      trustedProxyHops: runtime.config.trustedProxyHops,
    }),
    correlationId: randomUUID(),
  };
  try {
    const session = await resolveSessionByCookie(rawCookie, runtime, meta);
    if (session.status === "expired") return { status: "signed_out" };
    if (session.status === "temporary_error") return { status: "unavailable" };
    const response = await runtime.apiClient.fetchText("/api/me", {
      ...meta,
      accessToken: session.session.accessToken,
    });
    if (response.status === 401) return { status: "signed_out" };
    const displayName = response.status === 200 ? readDisplayName(response.text) : null;
    if (displayName !== null) return { status: "ok", displayName };
    runtime.logger.warn("bff_current_user_failed", {
      traceId: meta.correlationId,
      httpStatus: response.status,
    });
  } catch {
    runtime.logger.warn("bff_current_user_failed", { traceId: meta.correlationId });
  }
  return { status: "unavailable" };
}
