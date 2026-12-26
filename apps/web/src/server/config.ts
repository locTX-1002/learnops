import "server-only";
import { normalizeAllowedOrigin } from "./origin-check";
import { TOKEN_CIPHER_KEY_LENGTH } from "./token-cipher";

export const DEFAULT_TRUSTED_PROXY_HOPS = 1;
export const DEFAULT_API_TIMEOUT_MS = 90_000;
const MIN_INTERNAL_KEY_LENGTH = 32;
const CONFIG_KEY = Symbol.for("learnops.bff.config");
const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;

export interface BffConfig {
  bffDatabaseUrl: string;
  sessionKey: Buffer;
  internalApiKey: string;
  apiBaseUrl: string;
  appOrigin: string;
  trustedProxyHops: number;
  apiTimeoutMs: number;
}

function readRequired(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = env[name];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Thiếu biến môi trường ${name}.`);
  }
  return value.trim();
}

function parseSessionKey(raw: string): Buffer {
  // Kiểm chặt định dạng base64 để tránh Node tự bỏ qua ký tự rác khi giải mã.
  if (raw.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(raw)) {
    throw new Error("Biến môi trường BFF_SESSION_KEY phải là base64 hợp lệ của đúng 32 byte.");
  }

  const decoded = Buffer.from(raw, "base64");
  if (decoded.length !== TOKEN_CIPHER_KEY_LENGTH || decoded.toString("base64") !== raw) {
    throw new Error("Biến môi trường BFF_SESSION_KEY phải giải mã ra đúng 32 byte.");
  }

  return decoded;
}

function parseDatabaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Biến môi trường BFF_DATABASE_URL không đúng định dạng URL PostgreSQL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Biến môi trường BFF_DATABASE_URL phải dùng giao thức postgres:// hoặc postgresql://.");
  }
  return raw;
}

function parseApiBaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Biến môi trường API_BASE_URL không đúng định dạng URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Biến môi trường API_BASE_URL phải dùng giao thức http:// hoặc https://.");
  }
  return parsed.href.replace(/\/+$/, "");
}

function parseAppOrigin(raw: string): string {
  try {
    return normalizeAllowedOrigin(raw);
  } catch {
    throw new Error("Biến môi trường APP_BASE_URL không đúng định dạng URL http/https.");
  }
}

function parseNonNegativeInt(
  raw: string | undefined,
  name: string,
  defaultValue: number,
  minValue = 0,
): number {
  if (raw === undefined || raw === "") {
    return defaultValue;
  }
  if (!NON_NEGATIVE_INT_REGEX.test(raw)) {
    throw new Error(`Biến môi trường ${name} phải là số nguyên không âm.`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < minValue) {
    throw new Error(`Biến môi trường ${name} không hợp lệ (tối thiểu ${minValue}).`);
  }
  return value;
}

export function parseConfig(
  env: Readonly<Record<string, string | undefined>>,
): BffConfig {
  const bffDatabaseUrl = parseDatabaseUrl(readRequired(env, "BFF_DATABASE_URL"));
  const sessionKey = parseSessionKey(readRequired(env, "BFF_SESSION_KEY"));
  const internalApiKey = readRequired(env, "INTERNAL_API_KEY");
  if (internalApiKey.length < MIN_INTERNAL_KEY_LENGTH) {
    throw new Error(`Biến môi trường INTERNAL_API_KEY phải có ít nhất ${MIN_INTERNAL_KEY_LENGTH} ký tự.`);
  }
  const apiBaseUrl = parseApiBaseUrl(readRequired(env, "API_BASE_URL"));
  const appOrigin = parseAppOrigin(readRequired(env, "APP_BASE_URL"));
  const trustedProxyHops = parseNonNegativeInt(
    env.TRUSTED_PROXY_HOPS,
    "TRUSTED_PROXY_HOPS",
    DEFAULT_TRUSTED_PROXY_HOPS,
    0,
  );
  const apiTimeoutMs = parseNonNegativeInt(
    env.API_TIMEOUT_MS,
    "API_TIMEOUT_MS",
    DEFAULT_API_TIMEOUT_MS,
    1,
  );

  return {
    bffDatabaseUrl,
    sessionKey,
    internalApiKey,
    apiBaseUrl,
    appOrigin,
    trustedProxyHops,
    apiTimeoutMs,
  };
}

export function getConfig(): BffConfig {
  const store = globalThis as Record<symbol, BffConfig | undefined>;
  if (!store[CONFIG_KEY]) {
    store[CONFIG_KEY] = parseConfig(process.env);
  }
  return store[CONFIG_KEY];
}

export function resetConfigCacheForTest(): void {
  const store = globalThis as Record<symbol, BffConfig | undefined>;
  delete store[CONFIG_KEY];
}
