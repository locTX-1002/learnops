import "server-only";
import { isIP } from "node:net";

const IPV4_MAPPED_REGEX = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

export interface ClientIpInput {
  forwardedFor: string | readonly string[] | null | undefined;
  remoteAddress: string | null | undefined;
  trustedProxyHops: number;
}

export function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const mapped = IPV4_MAPPED_REGEX.exec(trimmed);
  if (mapped && isIP(mapped[1]) === 4) {
    return mapped[1];
  }

  return isIP(trimmed) !== 0 ? trimmed : null;
}

function splitForwardedFor(header: string | readonly string[] | null | undefined): string[] {
  if (!header) {
    return [];
  }
  const values = Array.isArray(header) ? header : [header];
  const parts: string[] = [];
  for (const value of values) {
    for (const piece of value.split(",")) {
      parts.push(piece.trim());
    }
  }
  return parts;
}

export function resolveClientIp(input: ClientIpInput): string | null {
  if (!Number.isInteger(input.trustedProxyHops) || input.trustedProxyHops < 0) {
    return null;
  }

  // Không có proxy đứng trước (local/dev): bỏ qua X-Forwarded-For giả, chỉ tin địa chỉ TCP.
  if (input.trustedProxyHops === 0) {
    return normalizeIp(input.remoteAddress);
  }

  const parts = splitForwardedFor(input.forwardedFor);
  // Đếm từ bên phải theo đúng số proxy tin cậy; thiếu phần tử thì không đoán (ADR-0004).
  if (parts.length < input.trustedProxyHops) {
    return null;
  }

  const target = parts[parts.length - input.trustedProxyHops];
  return normalizeIp(target);
}
