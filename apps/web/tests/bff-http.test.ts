import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_JSON_BODY_BYTES,
  pickOptionalStringFields,
  readJsonObjectBody,
  sanitizeApiErrorResponse,
} from "@/server/bff-http";
import { getBffErrorMessage, resolveAcceptLanguage } from "@/server/bff-messages";
import { getBffRuntime, resetBffRuntimeForTest } from "@/server/bff-runtime";

function createStreamRequest(
  bytes: Uint8Array,
  headers: Record<string, string> = {},
): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Cắt nhiều mảnh nhỏ để mô phỏng stream không gửi kèm Content-Length.
      const chunkSize = 1024;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });

  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: stream,
    duplex: "half",
  };
  return new Request("https://learnops.test/bff/auth/login", init);
}

function buildJsonBytesOfExactSize(size: number, prefix = '{"a":"', suffix = '"}'): Uint8Array {
  const enc = new TextEncoder();
  const baseLen = enc.encode(prefix).length + enc.encode(suffix).length;
  const fillLen = size - baseLen;
  if (fillLen < 0) {
    throw new Error("Kích thước nhỏ hơn phần khung JSON.");
  }
  return enc.encode(`${prefix}${"x".repeat(fillLen)}${suffix}`);
}

describe("bff-messages", () => {
  it("resolveAcceptLanguage xử lý vi, en, trọng số q và mặc định vi", () => {
    expect(resolveAcceptLanguage(null)).toBe("vi");
    expect(resolveAcceptLanguage(undefined)).toBe("vi");
    expect(resolveAcceptLanguage("")).toBe("vi");
    expect(resolveAcceptLanguage("vi")).toBe("vi");
    expect(resolveAcceptLanguage("vi-VN")).toBe("vi");
    expect(resolveAcceptLanguage("en")).toBe("en");
    expect(resolveAcceptLanguage("en-US,en;q=0.9,vi;q=0.8")).toBe("en");
    expect(resolveAcceptLanguage("en;q=0.5,vi;q=0.9")).toBe("vi");
    expect(resolveAcceptLanguage("en;q=0")).toBe("vi");
    expect(resolveAcceptLanguage("fr-FR,de;q=0.8")).toBe("vi");
  });

  it("trả đủ câu lỗi vi và en cho mọi mã BFF tự sinh", () => {
    const codes = [
      "validation_failed",
      "origin_rejected",
      "payload_too_large",
      "api_unavailable",
    ] as const;
    for (const code of codes) {
      const vi = getBffErrorMessage(code, "vi");
      const en = getBffErrorMessage(code, "en");
      expect(vi.title.length).toBeGreaterThan(0);
      expect(vi.detail.length).toBeGreaterThan(0);
      expect(en.title.length).toBeGreaterThan(0);
      expect(en.detail.length).toBeGreaterThan(0);
      expect(vi.title).not.toBe(en.title);
    }
  });
});

describe("bff-http readJsonObjectBody", () => {
  it.each([
    { label: "thiếu Content-Type", contentType: undefined },
    { label: "text/plain", contentType: "text/plain" },
    { label: "form-urlencoded", contentType: "application/x-www-form-urlencoded" },
    { label: "application/json-patch+json", contentType: "application/json-patch+json" },
  ])("từ chối $label với 400 validation_failed", async ({ contentType }) => {
    const headers: Record<string, string> = {};
    if (contentType) {
      headers["content-type"] = contentType;
    }
    const req = new Request("https://learnops.test/bff/auth/login", {
      method: "POST",
      headers,
      body: '{"email":"a@learnops.test"}',
    });

    const result = await readJsonObjectBody(req);
    expect(result).toEqual({ ok: false, status: 400, code: "validation_failed" });
  });

  it("chấp nhận application/json; charset=utf-8", async () => {
    const req = new Request("https://learnops.test/bff/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: '{"email":"a@learnops.test"}',
    });

    const result = await readJsonObjectBody(req);
    expect(result).toEqual({ ok: true, data: { email: "a@learnops.test" } });
  });

  it.each([
    { label: "body rỗng", body: "" },
    { label: "JSON hỏng", body: "{hong" },
    { label: "mảng JSON", body: '["a"]' },
    { label: "null", body: "null" },
    { label: "chuỗi", body: '"hello"' },
    { label: "số", body: "123" },
  ])("từ chối $label với 400 validation_failed", async ({ body }) => {
    const req = new Request("https://learnops.test/bff/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });

    const result = await readJsonObjectBody(req);
    expect(result).toEqual({ ok: false, status: 400, code: "validation_failed" });
  });

  it("từ chối byte UTF-8 không hợp lệ với 400 validation_failed", async () => {
    const badUtf8 = new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d]);
    const req = createStreamRequest(badUtf8);

    const result = await readJsonObjectBody(req);
    expect(result).toEqual({ ok: false, status: 400, code: "validation_failed" });
  });

  it("mốc biên thân 16 KB (16383 nhận, 16384 nhận, 16385 trả 413) kể cả UTF-8 nhiều byte và không có Content-Length", async () => {
    expect(MAX_JSON_BODY_BYTES).toBe(16_384);

    const b16383 = buildJsonBytesOfExactSize(16_383);
    expect(b16383.length).toBe(16_383);
    const r1 = await readJsonObjectBody(createStreamRequest(b16383));
    expect(r1.ok).toBe(true);

    const b16384 = buildJsonBytesOfExactSize(16_384);
    expect(b16384.length).toBe(16_384);
    const r2 = await readJsonObjectBody(createStreamRequest(b16384));
    expect(r2.ok).toBe(true);

    const b16385 = buildJsonBytesOfExactSize(16_385);
    expect(b16385.length).toBe(16_385);
    const r3 = await readJsonObjectBody(createStreamRequest(b16385));
    expect(r3).toEqual({ ok: false, status: 413, code: "payload_too_large" });

    // Ký tự tiếng Việt UTF-8 3 byte: số ký tự ít hơn 16.384 nhưng số byte vượt mốc -> phải 413.
    const multiByte = new TextEncoder().encode(`{"a":"${"ề".repeat(5_500)}"}`);
    expect(multiByte.length).toBeGreaterThan(16_384);
    const r4 = await readJsonObjectBody(createStreamRequest(multiByte));
    expect(r4).toEqual({ ok: false, status: 413, code: "payload_too_large" });
  });

  it("không tin Content-Length nói dối (khai nhỏ gửi lớn -> 413; khai lớn gửi nhỏ -> nhận)", async () => {
    const bigBytes = buildJsonBytesOfExactSize(16_385);
    const lieSmall = createStreamRequest(bigBytes, { "content-length": "10" });
    expect(await readJsonObjectBody(lieSmall)).toEqual({
      ok: false,
      status: 413,
      code: "payload_too_large",
    });

    const smallBytes = new TextEncoder().encode('{"email":"a@learnops.test"}');
    const lieLarge = createStreamRequest(smallBytes, { "content-length": "99999" });
    expect(await readJsonObjectBody(lieLarge)).toEqual({
      ok: true,
      data: { email: "a@learnops.test" },
    });
  });
});

describe("bff-http pickOptionalStringFields", () => {
  it("chỉ giữ trường cho phép và nhận string/null/undefined", () => {
    const picked = pickOptionalStringFields(
      { email: "a@learnops.test", language: null, role: "admin", extra: 123 },
      ["email", "language", "turnstileToken"],
    );
    expect(picked).toEqual({
      ok: true,
      data: { email: "a@learnops.test", language: null },
    });
  });

  it.each([123, true, {}, []])("từ chối kiểu sai %j của trường cho phép", (badValue) => {
    const picked = pickOptionalStringFields({ email: badValue }, ["email"]);
    expect(picked).toEqual({ ok: false });
  });
});

describe("bff-http sanitizeApiErrorResponse", () => {
  it("chỉ giữ đúng 9 trường cho phép và giữ Retry-After", () => {
    const raw = JSON.stringify({
      title: "Tạm khóa",
      status: 423,
      code: "locked",
      detail: "Chờ một lát.",
      errors: { email: ["sai"] },
      attemptsLeft: 2,
      retryAfterSeconds: 60,
      turnstileRequired: true,
      traceId: "00-abc-01",
      stackTrace: "bi-mat-he-thong",
      accessToken: "jwt-lo",
      reason: "internal_detail",
    });

    const result = sanitizeApiErrorResponse(423, raw, "60");
    expect(result).toEqual({
      kind: "error",
      status: 423,
      retryAfter: "60",
      body: {
        title: "Tạm khóa",
        status: 423,
        code: "locked",
        detail: "Chờ một lát.",
        errors: { email: ["sai"] },
        attemptsLeft: 2,
        retryAfterSeconds: 60,
        turnstileRequired: true,
        traceId: "00-abc-01",
      },
    });
  });

  it("chuyển internal_key_invalid, JSON hỏng và body thiếu code thành unavailable", () => {
    expect(
      sanitizeApiErrorResponse(
        401,
        JSON.stringify({ status: 401, code: "internal_key_invalid", title: "Sai khóa" }),
        null,
      ),
    ).toEqual({ kind: "unavailable", reason: "internal_key_invalid" });

    expect(sanitizeApiErrorResponse(502, "<html>Bad Gateway</html>", null)).toEqual({
      kind: "unavailable",
      reason: "invalid_error_body",
    });

    expect(sanitizeApiErrorResponse(400, JSON.stringify({ status: 400 }), null)).toEqual({
      kind: "unavailable",
      reason: "invalid_error_body",
    });
  });
});

describe("bff-runtime singleton", () => {
  const savedEnv = { ...process.env };

  afterEach(async () => {
    await resetBffRuntimeForTest();
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  });

  it("khởi tạo một lần duy nhất trên globalThis", () => {
    process.env.BFF_DATABASE_URL = "postgresql://learnops_bff:pass@127.0.0.1:5432/learnops";
    process.env.BFF_SESSION_KEY = randomBytes(32).toString("base64");
    process.env.INTERNAL_API_KEY = "k".repeat(40);
    process.env.API_BASE_URL = "http://127.0.0.1:5131";
    process.env.APP_BASE_URL = "https://learnops.test";
    process.env.TRUSTED_PROXY_HOPS = "1";
    process.env.API_TIMEOUT_MS = "5000";

    const first = getBffRuntime();
    const second = getBffRuntime();
    expect(first).toBe(second);
    expect(
      (globalThis as Record<symbol, unknown>)[Symbol.for("learnops.bff.runtime")],
    ).toBe(first);
  });
});
