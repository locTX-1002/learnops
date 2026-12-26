import "server-only";
import { getConfig } from "./config";
import { defaultLogger } from "./logger";

const WAKE_INTERVAL_MS = 5 * 60 * 1000;
const WAKE_TIMEOUT_MS = 90_000;
let lastWakeAt = Number.NEGATIVE_INFINITY;

/** API trên Render ngủ khi vắng khách: gọi trước lúc người dùng còn đang gõ (NFR-01). Không bao giờ ném lỗi. */
export async function wakeApi(now = Date.now(), fetchImpl: typeof fetch = fetch): Promise<void> {
  if (now - lastWakeAt < WAKE_INTERVAL_MS) return;
  lastWakeAt = now;
  try {
    await fetchImpl(`${getConfig().apiBaseUrl}/health`, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(WAKE_TIMEOUT_MS),
    });
  } catch {
    lastWakeAt = Number.NEGATIVE_INFINITY;
    defaultLogger.warn("bff_api_wakeup_failed", {});
  }
}

export function resetWakeupForTest(): void {
  lastWakeAt = Number.NEGATIVE_INFINITY;
}
