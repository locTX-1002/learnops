import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE_NAME = "__Host-learnops_session";
export const SESSION_COOKIE_BYTES = 32;
const VALID_COOKIE_REGEX = /^[A-Za-z0-9_-]{43}$/;

export interface SessionCookieOptions {
  httpOnly: true;
  secure: true;
  sameSite: "lax";
  path: "/";
  maxAge?: number;
}

export function generateSessionCookie(): string {
  return randomBytes(SESSION_COOKIE_BYTES).toString("base64url");
}

export function hashSessionCookie(rawCookie: string): Buffer {
  // Chỉ lưu SHA-256 của cookie trong DB để lộ bản sao DB cũng không mạo danh được phiên.
  return createHash("sha256").update(rawCookie, "utf8").digest();
}

export function buildSessionCookieOptions(maxAgeSeconds?: number): SessionCookieOptions {
  const options: SessionCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
  };
  if (maxAgeSeconds !== undefined) {
    options.maxAge = maxAgeSeconds;
  }
  return options;
}

export function serializeSessionCookie(rawCookie: string, maxAgeSeconds?: number): string {
  if (!VALID_COOKIE_REGEX.test(rawCookie)) {
    throw new Error("Giá trị cookie phiên không hợp lệ.");
  }
  // Tiền tố __Host- bắt buộc Secure, Path=/ và không có Domain.
  const parts = [
    `${SESSION_COOKIE_NAME}=${rawCookie}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ];
  if (maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
  }
  return parts.join("; ");
}

export function serializeClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readSessionCookieFromHeader(
  cookieHeader: string | null | undefined,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const name = trimmed.slice(0, separator);
    if (name !== SESSION_COOKIE_NAME) {
      continue;
    }
    const value = trimmed.slice(separator + 1);
    return VALID_COOKIE_REGEX.test(value) ? value : null;
  }

  return null;
}
