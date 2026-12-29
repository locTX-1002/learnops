import "server-only";
import { Pool } from "pg";
import { createApiClient, type BffApiClient } from "./api-client";
import { fetchWhenAwake } from "./api-wakeup";
import { getConfig, type BffConfig } from "./config";
import { defaultLogger, type BffLogger } from "./logger";
import { createSessionStore, type BffSessionStore } from "./session-store";
import { createTokenCipher } from "./token-cipher";

const RUNTIME_KEY = Symbol.for("learnops.bff.runtime");
const POOL_KEY = Symbol.for("learnops.bff.pool");
const DB_CONNECT_TIMEOUT_MS = 10_000;

export interface BffRuntime {
  config: BffConfig;
  store: BffSessionStore;
  apiClient: BffApiClient;
  clock: () => Date;
  logger: BffLogger;
}

type GlobalHolder = Record<symbol, unknown>;

export function getBffRuntime(): BffRuntime {
  // Khởi tạo lười và giữ trên globalThis để next build không đòi biến môi trường và hot reload không nhân đôi pool.
  const holder = globalThis as GlobalHolder;
  if (holder[RUNTIME_KEY]) {
    return holder[RUNTIME_KEY] as BffRuntime;
  }

  const config = getConfig();
  const pool = new Pool({
    connectionString: config.bffDatabaseUrl,
    connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
  });
  // Thiếu listener này, DB ngắt một kết nối rảnh là Node dừng cả tiến trình. Không ghi message vì có thể chứa chuỗi kết nối.
  pool.on("error", (error) => {
    defaultLogger.error("bff_db_idle_connection_error", { name: error.name });
  });
  const cipher = createTokenCipher(config.sessionKey);
  const store = createSessionStore(pool, cipher);
  const apiClient = createApiClient({
    apiBaseUrl: config.apiBaseUrl,
    internalApiKey: config.internalApiKey,
    timeoutMs: config.apiTimeoutMs,
    fetchImpl: fetchWhenAwake,
  });

  const runtime: BffRuntime = {
    config,
    store,
    apiClient,
    clock: () => new Date(),
    logger: defaultLogger,
  };

  holder[POOL_KEY] = pool;
  holder[RUNTIME_KEY] = runtime;
  return runtime;
}

export function setBffRuntimeForTest(runtime: BffRuntime): void {
  const holder = globalThis as GlobalHolder;
  holder[RUNTIME_KEY] = runtime;
}

export async function resetBffRuntimeForTest(): Promise<void> {
  const holder = globalThis as GlobalHolder;
  const pool = holder[POOL_KEY] as Pool | undefined;
  delete holder[RUNTIME_KEY];
  delete holder[POOL_KEY];
  if (pool) {
    await pool.end();
  }
}
