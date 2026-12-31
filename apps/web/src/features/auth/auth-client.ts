import type { Locale, MessageKey, MessageParams } from "@/i18n";

export interface Problem {
  status: number;
  code: string;
  errors: Record<string, string[]>;
  attemptsLeft?: number;
  retryAfterSeconds?: number;
  turnstileRequired?: boolean;
}

export type AuthResult<T> = { ok: true; data: T; clockOffsetMs: number } | { ok: false; problem: Problem };

export interface SignedInUser {
  id: string;
  email: string;
  displayName: string;
  uiLanguage: string;
  uiTheme: string;
  dailyGoal?: number;
  createdAt: string;
  status?: "active" | "pending_deletion";
  deletionDueAt?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseProblem(status: number, body: unknown): Problem {
  const source = isRecord(body) ? body : {};
  const errors: Problem["errors"] = {};
  if (isRecord(source.errors)) {
    for (const [field, messages] of Object.entries(source.errors)) {
      if (Array.isArray(messages)) errors[field] = messages.filter((m) => typeof m === "string");
    }
  }
  const problem: Problem = {
    status,
    code: typeof source.code === "string" ? source.code : "unknown",
    errors,
  };
  if (typeof source.attemptsLeft === "number") problem.attemptsLeft = source.attemptsLeft;
  if (typeof source.retryAfterSeconds === "number") problem.retryAfterSeconds = source.retryAfterSeconds;
  if (source.turnstileRequired === true) problem.turnstileRequired = true;
  return problem;
}

export async function postAuth<T>(path: string, body: object, locale: Locale): Promise<AuthResult<T>> {
  let response: Response;
  try {
    response = await fetch(`/bff/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept-language": locale },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, problem: { status: 0, code: "network", errors: {} } };
  }
  const data: unknown = response.status === 204 ? {} : await response.json().catch(() => null);
  if (!response.ok || !isRecord(data)) {
    return { ok: false, problem: parseProblem(response.status, data) };
  }
  // Đồng hồ máy người dùng có thể lệch, nên đếm ngược phải tính theo giờ máy chủ.
  const serverNow = Date.parse(response.headers.get("date") ?? "");
  return {
    ok: true,
    data: data as T,
    clockOffsetMs: Number.isNaN(serverNow) ? 0 : serverNow - Date.now(),
  };
}

const KNOWN_CODES = new Set([
  "invalid_credentials",
  "invalid_code",
  "locked",
  "link_expired",
  "already_registered",
  "password_pwned",
  "signup_closed",
  "ai_consent_required",
  "ai_disabled",
  "ai_region_blocked",
  "ai_generation_in_progress",
  "ai_quota_exceeded",
  "ai_paused",
  "ai_unavailable",
  "account_pending_deletion",
  "turnstile_required",
  "rate_limited",
  "email_quota_exhausted",
  "validation_failed",
  "api_unavailable",
  "week_locked",
  "homework_exists",
  "network",
]);

export function problemKey(problem: Problem): MessageKey {
  return (KNOWN_CODES.has(problem.code) ? `error.${problem.code}` : "error.unknown") as MessageKey;
}

export function problemParams(problem: Problem, locale: Locale, later: string): MessageParams {
  return {
    count: problem.attemptsLeft ?? 0,
    wait: problem.retryAfterSeconds ? formatWait(problem.retryAfterSeconds, locale) : later,
  };
}

/** Làm tròn lên để không hẹn sớm hơn lúc thật sự mở khóa. */
export function formatWait(seconds: number, locale: Locale): string {
  const [value, unit] =
    seconds < 60
      ? [Math.max(1, Math.ceil(seconds)), "second"]
      : seconds < 3600
        ? [Math.ceil(seconds / 60), "minute"]
        : [Math.ceil(seconds / 3600), "hour"];
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(value);
}
