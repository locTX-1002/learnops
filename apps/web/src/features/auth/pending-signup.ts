export const PENDING_SIGNUP_KEY = "learnops.signup";
const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Màn hình chờ mã, nhớ trên trình duyệt (FR-01). Không bao giờ chứa mã hay mật khẩu. */
export interface PendingSignup {
  /** Rỗng khi mã đã quá hạn: lúc đó màn hình hỏi lại email. */
  email: string;
  codeExpiresAt: number;
  resendAvailableAt: number;
  linkExpiresAt: number;
}

export function createPending(
  email: string,
  data: { codeExpiresAt: string; resendAvailableAt: string },
  clockOffsetMs: number,
  now: number,
): PendingSignup {
  return {
    email,
    codeExpiresAt: Date.parse(data.codeExpiresAt) - clockOffsetMs,
    resendAvailableAt: Date.parse(data.resendAvailableAt) - clockOffsetMs,
    linkExpiresAt: now + LINK_LIFETIME_MS,
  };
}

export function restorePending(raw: string | null, now: number): PendingSignup | null {
  if (!raw) return null;
  let value: Partial<PendingSignup> | null;
  try {
    value = JSON.parse(raw) as Partial<PendingSignup> | null;
  } catch {
    return null;
  }
  if (
    typeof value?.email !== "string" ||
    typeof value.codeExpiresAt !== "number" ||
    typeof value.resendAvailableAt !== "number" ||
    typeof value.linkExpiresAt !== "number" ||
    value.linkExpiresAt <= now
  ) {
    return null;
  }
  const { codeExpiresAt, resendAvailableAt, linkExpiresAt } = value;
  const email = codeExpiresAt > now ? value.email : "";
  return { email, codeExpiresAt, resendAvailableAt, linkExpiresAt };
}

// Trình duyệt có thể chặn localStorage (chế độ riêng tư, hết chỗ): mất phần nhớ nhưng vẫn đăng ký được.
export function loadPending(): PendingSignup | null {
  try {
    const pending = restorePending(localStorage.getItem(PENDING_SIGNUP_KEY), Date.now());
    if (pending) savePending(pending);
    else clearPending();
    return pending;
  } catch {
    return null;
  }
}

export function savePending(pending: PendingSignup): void {
  try {
    localStorage.setItem(PENDING_SIGNUP_KEY, JSON.stringify(pending));
  } catch {}
}

export function clearPending(): void {
  try {
    localStorage.removeItem(PENDING_SIGNUP_KEY);
  } catch {}
}
