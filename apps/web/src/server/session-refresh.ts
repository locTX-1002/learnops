import "server-only";
import type { BffApiClient, RefreshErrorCause } from "./api-client";
import type { BffLogger } from "./logger";
import { hashSessionCookie } from "./session-cookie";
import {
  LAST_SEEN_UPDATE_INTERVAL_MS,
  type BffSessionRecord,
  type BffSessionStore,
} from "./session-store";

const IN_FLIGHT_KEY = Symbol.for("learnops.bff.sessionRefreshInFlight");

export type EnsureFreshSessionResult =
  | { status: "ok"; session: BffSessionRecord; refreshed: boolean }
  | { status: "expired"; reason: "expired" | "reused" | "not_found" | "corrupted" }
  | { status: "temporary_error"; cause: RefreshErrorCause; httpStatus?: number };

export interface SessionRefreshDeps {
  store: BffSessionStore;
  apiClient: Pick<BffApiClient, "refreshTokens">;
  clock: () => Date;
  logger: BffLogger;
}

export interface SessionRefreshMeta {
  clientIp?: string | null;
  correlationId?: string | null;
  forceRefresh?: boolean;
}

export function getRefreshInFlightMap(): Map<string, Promise<EnsureFreshSessionResult>> {
  // Đặt trên globalThis để Next.js nạp lại module vẫn dùng chung một bảng single-flight (ADR-0003).
  const holder = globalThis as Record<
    symbol,
    Map<string, Promise<EnsureFreshSessionResult>> | undefined
  >;
  if (!holder[IN_FLIGHT_KEY]) {
    holder[IN_FLIGHT_KEY] = new Map<string, Promise<EnsureFreshSessionResult>>();
  }
  return holder[IN_FLIGHT_KEY];
}

export function isAccessTokenExpired(accessExpiresAt: Date, now: Date): boolean {
  return accessExpiresAt.getTime() <= now.getTime();
}

async function runSingleFlightRefresh(
  snapshot: BffSessionRecord,
  deps: SessionRefreshDeps,
  meta: SessionRefreshMeta,
): Promise<EnsureFreshSessionResult> {
  // Đọc lại DB ngay khi giành lượt: request trước có thể vừa ghi token mới ngay lúc ta vào hàng.
  const latestLookup = await deps.store.findById(snapshot.id);
  if (latestLookup.status === "missing") {
    return { status: "expired", reason: "not_found" };
  }
  if (latestLookup.status === "corrupted") {
    return { status: "expired", reason: "corrupted" };
  }

  const latest = latestLookup.session;
  const checkTime = deps.clock();
  if (
    latest.tokenVersion !== snapshot.tokenVersion ||
    (!meta.forceRefresh && !isAccessTokenExpired(latest.accessExpiresAt, checkTime))
  ) {
    return { status: "ok", session: latest, refreshed: false };
  }

  // Không giữ kết nối hay transaction DB trong lúc chờ API (API ngủ có thể mất ~60 giây).
  const apiResult = await deps.apiClient.refreshTokens(latest.refreshToken, {
    clientIp: meta.clientIp,
    correlationId: meta.correlationId,
  });

  if (apiResult.status === "unauthorized") {
    if (apiResult.reason === "reused") {
      // TC-153: ghi đếm số lần nhận reused, tuyệt đối không log token, cookie hay IP đầy đủ.
      deps.logger.warn("bff_refresh_reused", {
        sessionId: latest.id,
        ...(meta.correlationId ? { correlationId: meta.correlationId } : {}),
      });
    }
    await deps.store.deleteById(latest.id);
    return { status: "expired", reason: apiResult.reason };
  }

  if (apiResult.status === "temporary_error") {
    // TC-153: lỗi tạm thời phải giữ dòng phiên để lượt sau thử lại.
    deps.logger.warn("bff_refresh_transient_error", {
      sessionId: latest.id,
      cause: apiResult.cause,
      ...(apiResult.httpStatus !== undefined ? { httpStatus: apiResult.httpStatus } : {}),
      ...(meta.correlationId ? { correlationId: meta.correlationId } : {}),
    });
    return {
      status: "temporary_error",
      cause: apiResult.cause,
      ...(apiResult.httpStatus !== undefined ? { httpStatus: apiResult.httpStatus } : {}),
    };
  }

  const writeTime = deps.clock();
  const updated = await deps.store.updateTokensIfVersionMatches({
    id: latest.id,
    expectedTokenVersion: latest.tokenVersion,
    accessToken: apiResult.tokens.accessToken,
    accessExpiresAt: apiResult.tokens.accessTokenExpiresAt,
    refreshToken: apiResult.tokens.refreshToken,
    now: writeTime,
  });

  if (!updated.updated) {
    // 0 dòng khớp nghĩa là phiên vừa được nơi khác làm mới hoặc bị xóa; bỏ token vừa nhận và đọc lại DB.
    const reloaded = await deps.store.findById(latest.id);
    if (reloaded.status === "ok") {
      return { status: "ok", session: reloaded.session, refreshed: false };
    }
    return {
      status: "expired",
      reason: reloaded.status === "corrupted" ? "corrupted" : "not_found",
    };
  }

  const lastSeenAt =
    latest.lastSeenAt.getTime() <= writeTime.getTime() - LAST_SEEN_UPDATE_INTERVAL_MS
      ? writeTime
      : latest.lastSeenAt;

  return {
    status: "ok",
    refreshed: true,
    session: {
      ...latest,
      accessToken: apiResult.tokens.accessToken,
      accessExpiresAt: apiResult.tokens.accessTokenExpiresAt,
      refreshToken: apiResult.tokens.refreshToken,
      tokenVersion: updated.tokenVersion ?? latest.tokenVersion + 1,
      lastSeenAt,
    },
  };
}

export async function ensureFreshSession(
  session: BffSessionRecord,
  deps: SessionRefreshDeps,
  meta: SessionRefreshMeta = {},
): Promise<EnsureFreshSessionResult> {
  const now = deps.clock();
  if (!meta.forceRefresh && !isAccessTokenExpired(session.accessExpiresAt, now)) {
    // Vừa đọc phiên xong nên biết ngay có cần ghi không, khỏi thêm một lượt gọi DB cho mỗi request.
    const isStale = session.lastSeenAt.getTime() <= now.getTime() - LAST_SEEN_UPDATE_INTERVAL_MS;
    const touched = isStale && (await deps.store.touchLastSeenIfStale(session.id, now));
    return {
      status: "ok",
      refreshed: false,
      session: touched ? { ...session, lastSeenAt: now } : session,
    };
  }

  const inFlight = getRefreshInFlightMap();
  const existing = inFlight.get(session.id);
  if (existing) {
    return existing;
  }

  // Giữ mục single-flight cho tới khi ghi/xóa DB hoàn tất; xóa trong finally để phiên không bị kẹt.
  const task = runSingleFlightRefresh(session, deps, meta).finally(() => {
    inFlight.delete(session.id);
  });
  inFlight.set(session.id, task);
  return task;
}

export async function resolveSessionByCookie(
  rawCookie: string | null | undefined,
  deps: SessionRefreshDeps,
  meta: SessionRefreshMeta = {},
): Promise<EnsureFreshSessionResult> {
  if (!rawCookie) {
    return { status: "expired", reason: "not_found" };
  }

  const lookup = await deps.store.findByCookieHash(hashSessionCookie(rawCookie));
  if (lookup.status === "missing") {
    return { status: "expired", reason: "not_found" };
  }
  if (lookup.status === "corrupted") {
    return { status: "expired", reason: "corrupted" };
  }

  return ensureFreshSession(lookup.session, deps, meta);
}
