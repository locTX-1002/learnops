import { parseProblem, type Problem } from "@/features/auth/auth-client";
import type { Locale } from "@/i18n";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: Problem };

/** Gọi API dữ liệu qua cổng /bff/api. Hết phiên thì về trang đăng nhập, xong quay lại đúng chỗ đang đứng. */
export async function callApi<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  locale: Locale,
  body?: object,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`/bff/api/${path}`, {
      method,
      headers: { "accept-language": locale, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    return { ok: false, problem: { status: 0, code: "network", errors: {} } };
  }
  const data: unknown = response.status === 204 ? {} : await response.json().catch(() => null);
  if (response.ok && data !== null) return { ok: true, data: data as T };
  const problem = parseProblem(response.status, data);
  if (problem.code === "unauthenticated") {
    location.replace(`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
  }
  return { ok: false, problem };
}
