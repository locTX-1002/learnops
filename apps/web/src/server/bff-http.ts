import "server-only";
import { getBffErrorMessage, type BffErrorCode, type BffLanguage } from "./bff-messages";

export const MAX_JSON_BODY_BYTES = 16 * 1024;
export const SESSION_COOKIE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

const ALLOWED_API_ERROR_KEYS = [
  "title",
  "status",
  "code",
  "detail",
  "errors",
  "attemptsLeft",
  "retryAfterSeconds",
  "turnstileRequired",
  // Xung đột phiên bản, vượt cỡ và mục cha đang trong thùng rác: màn hình cần đọc để xử lý (BR-23, TC-172).
  "limitBytes",
  "currentVersion",
  "server",
  "parent",
  "traceId",
] as const;

const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });

export type ReadJsonBodyResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: 400 | 413; code: "validation_failed" | "payload_too_large" };

export type SanitizedApiErrorResult =
  | { kind: "error"; status: number; body: Record<string, unknown>; retryAfter: string | null }
  | { kind: "unavailable"; reason: "internal_key_invalid" | "invalid_error_body" };

function applyBaseHeaders(
  headers: Headers,
  options: { setCookie?: string; noReferrer?: boolean; retryAfter?: string | null },
): void {
  headers.set("cache-control", "no-store");
  if (options.noReferrer) {
    headers.set("referrer-policy", "no-referrer");
  }
  if (options.setCookie) {
    headers.set("set-cookie", options.setCookie);
  }
  if (options.retryAfter) {
    headers.set("retry-after", options.retryAfter);
  }
}

export function createBffProblemResponse(options: {
  status: number;
  code: BffErrorCode;
  language: BffLanguage;
  traceId: string;
  noReferrer?: boolean;
}): Response {
  const message = getBffErrorMessage(options.code, options.language);
  const headers = new Headers({
    "content-type": "application/problem+json; charset=utf-8",
  });
  applyBaseHeaders(headers, { noReferrer: options.noReferrer });

  return new Response(
    JSON.stringify({
      title: message.title,
      status: options.status,
      code: options.code,
      detail: message.detail,
      traceId: options.traceId,
    }),
    { status: options.status, headers },
  );
}

export function createJsonResponse(
  body: unknown,
  options: { status: number; setCookie?: string; noReferrer?: boolean; retryAfter?: string | null; problemJson?: boolean },
): Response {
  const headers = new Headers({
    "content-type": options.problemJson
      ? "application/problem+json; charset=utf-8"
      : "application/json; charset=utf-8",
  });
  applyBaseHeaders(headers, options);
  return new Response(JSON.stringify(body), { status: options.status, headers });
}

export function createNoContentResponse(
  options: { setCookie?: string; noReferrer?: boolean } = {},
): Response {
  const headers = new Headers();
  applyBaseHeaders(headers, options);
  return new Response(null, { status: 204, headers });
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isApplicationJsonContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const mediaType = contentType.split(";", 1)[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

export async function readJsonObjectBody(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): Promise<ReadJsonBodyResult> {
  if (!isApplicationJsonContentType(request.headers.get("content-type"))) {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  if (!request.body) {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  // Đếm byte thật khi đọc stream để chặn Content-Length nói dối hoặc request không gửi Content-Length.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, code: "payload_too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, code: "validation_failed" };
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = UTF8_FATAL_DECODER.decode(merged);
  } catch {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  if (!isPlainJsonObject(parsed)) {
    return { ok: false, status: 400, code: "validation_failed" };
  }

  return { ok: true, data: parsed };
}

export function pickOptionalStringFields<K extends string>(
  body: Record<string, unknown>,
  allowedKeys: readonly K[],
): { ok: true; data: Partial<Record<K, string | null>> } | { ok: false } {
  const result: Partial<Record<K, string | null>> = {};

  for (const key of allowedKeys) {
    if (!Object.hasOwn(body, key)) {
      continue;
    }
    const value = body[key];
    if (value === undefined) {
      continue;
    }
    if (value !== null && typeof value !== "string") {
      return { ok: false };
    }
    result[key] = value;
  }

  return { ok: true, data: result };
}

export function sanitizeApiErrorResponse(
  status: number,
  rawText: string,
  retryAfterHeader: string | null,
): SanitizedApiErrorResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    return { kind: "unavailable", reason: "invalid_error_body" };
  }

  if (!isPlainJsonObject(parsed)) {
    return { kind: "unavailable", reason: "invalid_error_body" };
  }

  if (typeof parsed.code !== "string" || parsed.code.length === 0) {
    return { kind: "unavailable", reason: "invalid_error_body" };
  }

  // Không lộ lỗi cấu hình khóa nội bộ ra trình duyệt.
  if (parsed.code === "internal_key_invalid") {
    return { kind: "unavailable", reason: "internal_key_invalid" };
  }

  const sanitized: Record<string, unknown> = {};
  for (const key of ALLOWED_API_ERROR_KEYS) {
    if (Object.hasOwn(parsed, key) && parsed[key] !== undefined) {
      sanitized[key] = parsed[key];
    }
  }
  sanitized.status = status;

  return {
    kind: "error",
    status,
    body: sanitized,
    retryAfter: retryAfterHeader && retryAfterHeader.trim().length > 0 ? retryAfterHeader : null,
  };
}
