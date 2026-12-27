import "server-only";
import type { ApiTextResponse } from "./api-client";
import { createBffProblemResponse, pickOptionalStringFields, readJsonObjectBody } from "./bff-http";
import { buildContext, callApiText, forwardApiError, rejectIfInvalidOrigin, type RequestContext } from "./bff-request";
import type { BffRuntime } from "./bff-runtime";

export async function readAndPickFields<K extends string>(
  request: Request,
  runtime: BffRuntime,
  ctx: RequestContext,
  allowedKeys: readonly K[],
): Promise<{ ok: true; data: Partial<Record<K, string | null>> } | { ok: false; response: Response }> {
  const bodyResult = await readJsonObjectBody(request);
  if (!bodyResult.ok) {
    runtime.logger.info("bff_auth_body_rejected", {
      route: ctx.route,
      traceId: ctx.traceId,
      code: bodyResult.code,
    });
    return {
      ok: false,
      response: createBffProblemResponse({
        status: bodyResult.status,
        code: bodyResult.code,
        language: ctx.language,
        traceId: ctx.traceId,
        noReferrer: ctx.noReferrer,
      }),
    };
  }

  const picked = pickOptionalStringFields(bodyResult.data, allowedKeys);
  if (!picked.ok) {
    runtime.logger.info("bff_auth_body_rejected", {
      route: ctx.route,
      traceId: ctx.traceId,
      code: "validation_failed",
    });
    return {
      ok: false,
      response: createBffProblemResponse({
        status: 400,
        code: "validation_failed",
        language: ctx.language,
        traceId: ctx.traceId,
        noReferrer: ctx.noReferrer,
      }),
    };
  }

  return picked;
}

interface AuthCall<K extends string> {
  /** Tên trong log, cũng là phần sau /api/auth/ của API. */
  route: string;
  fields: readonly K[];
  successStatus: number;
  /** Trang mở từ link trong email: không để lộ địa chỉ chứa token qua Referer. */
  noReferrer: boolean;
  /** Lệnh tạo phiên mới gửi kèm User-Agent, luôn lấy từ header trình duyệt để chống giả mạo từ body. */
  sendUserAgent?: boolean;
}

type AuthCallResult =
  | { ok: true; ctx: RequestContext; response: ApiTextResponse }
  | { ok: false; response: Response };

/** Phần chung của các lệnh xác thực: kiểm nguồn, chỉ nhận trường cho phép, gọi API, chuyển lỗi của API về trình duyệt. */
export async function postAuthFields<K extends string>(
  request: Request,
  runtime: BffRuntime,
  call: AuthCall<K>,
): Promise<AuthCallResult> {
  const ctx = buildContext(request, runtime, call.route, call.noReferrer);
  const rejected = rejectIfInvalidOrigin(request, runtime, ctx);
  if (rejected) {
    return { ok: false, response: rejected };
  }

  const picked = await readAndPickFields(request, runtime, ctx, call.fields);
  if (!picked.ok) {
    return picked;
  }

  const payload = call.sendUserAgent
    ? { ...picked.data, userAgent: request.headers.get("user-agent") ?? null }
    : picked.data;
  const called = await callApiText(runtime, ctx, `/api/auth/${call.route}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!called.ok) {
    return called;
  }
  if (called.response.status !== call.successStatus) {
    return { ok: false, response: await forwardApiError(runtime, ctx, called.response) };
  }
  return { ok: true, ctx, response: called.response };
}
