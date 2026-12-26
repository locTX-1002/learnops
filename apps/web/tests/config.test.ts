import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { getConfig, parseConfig, resetConfigCacheForTest } from "@/server/config";

const VALID_KEY_32 = randomBytes(32).toString("base64");
const VALID_INTERNAL_KEY = randomBytes(32).toString("base64url");
const VALID_DB_URL = "postgresql://learnops_bff:secret-db-pass@localhost:5432/learnops";

function makeEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    BFF_DATABASE_URL: VALID_DB_URL,
    BFF_SESSION_KEY: VALID_KEY_32,
    INTERNAL_API_KEY: VALID_INTERNAL_KEY,
    API_BASE_URL: "http://localhost:5131",
    APP_BASE_URL: "https://learnops.test",
    ...overrides,
  };
}

describe("config", () => {
  afterEach(() => {
    resetConfigCacheForTest();
  });

  it("đọc cấu hình hợp lệ và đặt mặc định TRUSTED_PROXY_HOPS = 1", () => {
    const config = parseConfig(makeEnv());

    expect(config.bffDatabaseUrl).toBe(VALID_DB_URL);
    expect(config.sessionKey).toHaveLength(32);
    expect(config.internalApiKey).toBe(VALID_INTERNAL_KEY);
    expect(config.apiBaseUrl).toBe("http://localhost:5131");
    expect(config.appOrigin).toBe("https://learnops.test");
    expect(config.trustedProxyHops).toBe(1);
    expect(config.apiTimeoutMs).toBe(90_000);
  });

  it.each([
    "BFF_DATABASE_URL",
    "BFF_SESSION_KEY",
    "INTERNAL_API_KEY",
    "API_BASE_URL",
    "APP_BASE_URL",
  ])("thiếu %s thì dừng và nêu đúng tên biến", (envName) => {
    expect(() => parseConfig(makeEnv({ [envName]: "" }))).toThrow(envName);
    expect(() => parseConfig(makeEnv({ [envName]: undefined }))).toThrow(envName);
  });

  it.each([
    [31, false],
    [32, true],
    [33, false],
  ])("mốc biên độ dài khóa BFF_SESSION_KEY %i byte", (length, shouldPass) => {
    const rawKey = randomBytes(length).toString("base64");
    const env = makeEnv({ BFF_SESSION_KEY: rawKey });

    if (shouldPass) {
      const config = parseConfig(env);
      expect(config.sessionKey).toHaveLength(32);
      return;
    }

    let message = "";
    try {
      parseConfig(env);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("BFF_SESSION_KEY");
    expect(message).not.toContain(rawKey);
  });

  it("khóa không phải base64 hợp lệ bị từ chối và không lộ giá trị", () => {
    const badValue = "not-base64-sentinel-xyz!!!";
    let message = "";
    try {
      parseConfig(makeEnv({ BFF_SESSION_KEY: badValue }));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain("BFF_SESSION_KEY");
    expect(message).not.toContain(badValue);
  });

  it("INTERNAL_API_KEY dưới 32 ký tự bị từ chối và không lộ giá trị", () => {
    const shortKey = "k".repeat(31);
    let message = "";
    try {
      parseConfig(makeEnv({ INTERNAL_API_KEY: shortKey }));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain("INTERNAL_API_KEY");
    expect(message).not.toContain(shortKey);
    expect(parseConfig(makeEnv({ INTERNAL_API_KEY: "k".repeat(32) })).internalApiKey).toHaveLength(32);
  });

  it("lỗi ở BFF_DATABASE_URL và APP_BASE_URL không in giá trị bí mật", () => {
    const badDb = "postgres-sentinel-secret-password";
    expect(() => parseConfig(makeEnv({ BFF_DATABASE_URL: badDb }))).toThrowError(
      new RegExp(`^(?!.*${badDb}).*BFF_DATABASE_URL`, "s"),
    );

    const badUrl = "not-a-valid-url-sentinel";
    expect(() => parseConfig(makeEnv({ APP_BASE_URL: badUrl }))).toThrowError(
      new RegExp(`^(?!.*${badUrl}).*APP_BASE_URL`, "s"),
    );
  });

  it.each([
    ["0", 0],
    ["1", 1],
    ["2", 2],
    ["", 1],
    [undefined, 1],
  ])("TRUSTED_PROXY_HOPS=%s được chấp nhận thành %i", (raw, expected) => {
    expect(parseConfig(makeEnv({ TRUSTED_PROXY_HOPS: raw })).trustedProxyHops).toBe(expected);
  });

  it.each(["-1", "1.5", "abc", "1abc", " 1 "])("TRUSTED_PROXY_HOPS=%s bị từ chối", (raw) => {
    expect(() => parseConfig(makeEnv({ TRUSTED_PROXY_HOPS: raw }))).toThrow("TRUSTED_PROXY_HOPS");
  });

  it("getConfig chỉ đọc và kiểm biến môi trường một lần", () => {
    const originalEnv = { ...process.env };
    try {
      Object.assign(process.env, makeEnv());
      const first = getConfig();
      process.env.BFF_SESSION_KEY = "bi-thay-doi-sau-khi-nap";
      const second = getConfig();

      expect(second).toBe(first);
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in originalEnv)) {
          delete process.env[key];
        }
      }
      Object.assign(process.env, originalEnv);
    }
  });
});
