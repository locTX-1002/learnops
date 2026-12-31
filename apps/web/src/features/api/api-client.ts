import { parseProblem, type Problem } from "@/features/auth/auth-client";
import type { Locale } from "@/i18n";

/** body là nguyên phản hồi lỗi, cho màn hình cần đọc thêm (ví dụ bản trên máy chủ khi xung đột). */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: Problem; body?: unknown };

export const PENDING_DELETION_EVENT = "learnops:pending-deletion";

/** Bắn ra với `detail` là số lệnh đọc đang chờ quá lâu, thường vì máy chủ vừa ngủ dậy. */
export const SLOW_READS_EVENT = "learnops:slow-reads";
const SLOW_AFTER_MS = 4_000;
let slowReads = 0;

function countSlow(change: 1 | -1) {
  slowReads += change;
  window.dispatchEvent(new CustomEvent(SLOW_READS_EVENT, { detail: slowReads }));
}

/** Trả về hàm gọi khi lệnh đã xong. */
function watchSlowRead(): () => void {
  let isSlow = false;
  const timer = setTimeout(() => {
    isSlow = true;
    countSlow(1);
  }, SLOW_AFTER_MS);
  return () => {
    clearTimeout(timer);
    if (isSlow) countSlow(-1);
  };
}

let leavingToLogin = false;

/** Đang bị đưa về đăng nhập vì hết phiên. Nháp đã giữ rồi, đừng chặn lại bằng hộp "Rời trang?". */
export const isLeavingToLogin = () => leavingToLogin;

/** Gọi API dữ liệu qua cổng /bff/api. Hết phiên thì về trang đăng nhập, xong quay lại đúng chỗ đang đứng. */
export async function callApi<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  locale: Locale,
  body?: object,
  options?: { signal?: AbortSignal },
): Promise<ApiResult<T>> {
  let response: Response;
  const finished = method === "GET" ? watchSlowRead() : undefined;
  try {
    response = await fetch(`/bff/api/${path}`, {
      method,
      headers: { "accept-language": locale, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: options?.signal,
    });
  } catch {
    return { ok: false, problem: { status: 0, code: options?.signal?.aborted ? "aborted" : "network", errors: {} } };
  } finally {
    finished?.();
  }
  const data: unknown = response.status === 204 ? {} : await response.json().catch(() => null);
  if (response.ok && data !== null) {
    if (path === "me" && typeof data === "object" && data !== null) {
      if ("displayName" in data && typeof (data as { displayName?: unknown }).displayName === "string") {
        const name = (data as { displayName: string }).displayName.trim();
        if (name) {
          try {
            window.sessionStorage.setItem("learnops:user-display-name", name);
          } catch {
            // Ignore private-browsing storage limits.
          }
          window.dispatchEvent(new CustomEvent<string>("learnops:user-profile", { detail: name }));
        }
      }
      if ("status" in data && (data as { status?: unknown }).status === "pending_deletion") {
        const deletionDueAt = (data as { deletionDueAt?: string | null }).deletionDueAt ?? null;
        window.dispatchEvent(new CustomEvent(PENDING_DELETION_EVENT, { detail: { deletionDueAt } }));
      }
    }
    return { ok: true, data: data as T };
  }
  const problem = parseProblem(response.status, data);
  if (problem.code === "account_pending_deletion" && !options?.signal?.aborted) {
    window.dispatchEvent(new CustomEvent(PENDING_DELETION_EVENT, { detail: { deletionDueAt: null } }));
  }
  if (problem.code === "unauthenticated" && !options?.signal?.aborted) {
    leavingToLogin = true;
    location.replace(`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
  }
  return { ok: false, problem, body: data };
}
