import "server-only";

export type OriginCheckResult =
  | { ok: true; origin: string }
  | { ok: false; status: 403; code: "origin_rejected" };

// Header Origin chuẩn chỉ gồm giao thức://tên-máy[:cổng], không đường dẫn hay userinfo.
const STRICT_ORIGIN_REGEX = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\/[^/?#@\s]+$/;

export function normalizeAllowedOrigin(appBaseUrl: string): string {
  const parsed = new URL(appBaseUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Origin phải dùng giao thức http hoặc https.");
  }
  return parsed.origin;
}

export function checkOrigin(
  originHeader: string | null | undefined,
  allowedOrigin: string,
): OriginCheckResult {
  if (!originHeader || originHeader.toLowerCase() === "null") {
    return { ok: false, status: 403, code: "origin_rejected" };
  }
  if (!STRICT_ORIGIN_REGEX.test(originHeader)) {
    return { ok: false, status: 403, code: "origin_rejected" };
  }

  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return { ok: false, status: 403, code: "origin_rejected" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, status: 403, code: "origin_rejected" };
  }

  // So đúng chuỗi origin đã chuẩn hóa (giao thức + tên máy + cổng) để chặn đuôi tên miền giả.
  if (parsed.origin !== allowedOrigin) {
    return { ok: false, status: 403, code: "origin_rejected" };
  }

  return { ok: true, origin: parsed.origin };
}

export function createOriginRejectedResponse(traceId?: string): Response {
  const body = {
    title: "Nguồn yêu cầu không hợp lệ",
    status: 403,
    code: "origin_rejected",
    ...(traceId ? { traceId } : {}),
  };
  return new Response(JSON.stringify(body), {
    status: 403,
    headers: {
      "content-type": "application/problem+json; charset=utf-8",
    },
  });
}

export async function assertSameOrigin(
  request: Request,
  allowedOrigin: string,
  onAllowed: () => Promise<Response>,
): Promise<Response> {
  const result = checkOrigin(request.headers.get("origin"), allowedOrigin);
  if (!result.ok) {
    return createOriginRejectedResponse();
  }
  return onAllowed();
}
