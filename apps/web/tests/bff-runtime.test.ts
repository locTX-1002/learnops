import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBffRuntime, resetBffRuntimeForTest } from "@/server/bff-runtime";
import { resetConfigCacheForTest } from "@/server/config";

const POOL_KEY = Symbol.for("learnops.bff.pool");

describe("getBffRuntime", () => {
  beforeEach(() => {
    vi.stubEnv("BFF_DATABASE_URL", "postgresql://u:p@127.0.0.1:1/none");
    vi.stubEnv("BFF_SESSION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("INTERNAL_API_KEY", "k".repeat(40));
    vi.stubEnv("API_BASE_URL", "http://127.0.0.1:1");
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    resetConfigCacheForTest();
  });

  afterEach(async () => {
    await resetBffRuntimeForTest();
    resetConfigCacheForTest();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("DB ngắt kết nối rảnh thì ghi log, không làm sập tiến trình", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    getBffRuntime();
    const pool = (globalThis as Record<symbol, unknown>)[POOL_KEY] as Pool;

    expect(() => pool.emit("error", new Error("terminating postgresql://u:p@host"), undefined as never)).not.toThrow();
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]![0])).not.toContain("u:p");
  });

  it("gọi nhiều lần vẫn dùng chung một runtime", () => {
    expect(getBffRuntime()).toBe(getBffRuntime());
  });
});
