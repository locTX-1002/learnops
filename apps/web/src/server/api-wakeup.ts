import "server-only";
import { getConfig } from "./config";
import { defaultLogger } from "./logger";

/** Ngắn hơn 15 phút Render cho API ngủ, nên trong khoảng này chắc chắn API còn thức. */
const AWAKE_FOR_MS = 5 * 60 * 1000;
const WAKE_TIMEOUT_MS = 90_000;
const KNOCK_GAP_MS = 2_000;
let awakeAt = Number.NEGATIVE_INFINITY;
let waking: Promise<void> | null = null;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * API trên Render ngủ khi vắng khách. Gõ cửa /health tới khi API tỉnh (NFR-01). Không bao giờ ném lỗi.
 * Lúc đang tỉnh, Render trả 502 ngay lập tức, nên một lần gọi trả lời nhanh chưa có nghĩa là API đã chạy.
 */
export function wakeApi(now = Date.now(), fetchImpl: typeof fetch = fetch, wait = pause): Promise<void> {
  if (now - awakeAt < AWAKE_FOR_MS) return Promise.resolve();
  waking ??= knock(now, fetchImpl, wait).finally(() => {
    waking = null;
  });
  return waking;
}

/** API vừa trả lời một request thật thì khỏi gõ cửa. */
export function markApiAwake(now = Date.now()): void {
  awakeAt = now;
}

async function knock(now: number, fetchImpl: typeof fetch, wait: typeof pause): Promise<void> {
  const signal = AbortSignal.timeout(WAKE_TIMEOUT_MS);
  try {
    while (!signal.aborted) {
      const { status } = await fetchImpl(`${getConfig().apiBaseUrl}/health`, { cache: "no-store", redirect: "manual", signal });
      if (status !== 502 && status !== 503) return markApiAwake(now);
      await wait(KNOCK_GAP_MS);
    }
  } catch {
    // Mất mạng hoặc quá 90 giây: để request thật tự báo lỗi, lần sau gõ lại.
  }
  defaultLogger.warn("bff_api_wakeup_failed", {});
}

/**
 * Chờ API tỉnh rồi mới gửi, chứ không gửi rồi thử lại: lệnh làm mới phiên mà tới API hai lần
 * thì bị coi là dùng lại token cũ và người dùng bị đăng xuất.
 */
export const fetchWhenAwake: typeof fetch = async (input, init) => {
  await wakeApi();
  const response = await fetch(input, init);
  if (response.status < 500) markApiAwake();
  return response;
};

export function resetWakeupForTest(): void {
  awakeAt = Number.NEGATIVE_INFINITY;
  waking = null;
}
