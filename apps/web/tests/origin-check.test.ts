import { describe, expect, it, vi } from "vitest";
import {
  assertSameOrigin,
  checkOrigin,
  normalizeAllowedOrigin,
} from "@/server/origin-check";

describe("TC-100 origin-check", () => {
  const allowed = normalizeAllowedOrigin("https://learnops.test");

  it("chấp nhận đúng giao thức, tên máy và cổng (kể cả cổng mặc định)", () => {
    expect(checkOrigin("https://learnops.test", allowed)).toEqual({
      ok: true,
      origin: "https://learnops.test",
    });
    expect(checkOrigin("https://LEARNOPS.TEST:443", allowed)).toEqual({
      ok: true,
      origin: "https://learnops.test",
    });

    const httpAllowed = normalizeAllowedOrigin("http://localhost:3000/some-path");
    expect(httpAllowed).toBe("http://localhost:3000");
    expect(checkOrigin("http://localhost:3000", httpAllowed)).toEqual({
      ok: true,
      origin: "http://localhost:3000",
    });
  });

  it.each([
    { origin: null, label: "thiếu Origin" },
    { origin: undefined, label: "Origin undefined" },
    { origin: "", label: "Origin rỗng" },
    { origin: "null", label: "Origin null" },
    { origin: "NULL", label: "Origin NULL" },
    { origin: "https://evil.test", label: "tên miền khác" },
    { origin: "https://learnops.test.evil.test", label: "đuôi tên miền giả" },
    { origin: "https://sub.learnops.test", label: "tên miền con khác" },
    { origin: "https://learnops.test:8443", label: "khác cổng" },
    { origin: "http://learnops.test", label: "http thay vì https" },
    { origin: "https://learnops.test/", label: "có dấu gạch chéo cuối" },
    { origin: "https://learnops.test/app", label: "có đường dẫn" },
    { origin: "https://user@learnops.test", label: "có userinfo" },
  ])("từ chối $origin ($label) với 403 origin_rejected", ({ origin }) => {
    expect(checkOrigin(origin, allowed)).toEqual({
      ok: false,
      status: 403,
      code: "origin_rejected",
    });
  });

  it("assertSameOrigin chặn không cho gọi API khi Origin sai", async () => {
    const callApi = vi.fn(async () => new Response("ok", { status: 200 }));
    const badRequest = new Request("https://learnops.test/api/test", {
      method: "POST",
      headers: { origin: "https://learnops.test.evil.test" },
    });

    const response = await assertSameOrigin(badRequest, allowed, callApi);
    const body = (await response.json()) as { status: number; code: string };

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toContain("application/problem+json");
    expect(body.status).toBe(403);
    expect(body.code).toBe("origin_rejected");
    expect(callApi).not.toHaveBeenCalled();

    const okRequest = new Request("https://learnops.test/api/test", {
      method: "POST",
      headers: { origin: "https://learnops.test" },
    });
    const okResponse = await assertSameOrigin(okRequest, allowed, callApi);
    expect(okResponse.status).toBe(200);
    expect(callApi).toHaveBeenCalledTimes(1);
  });
});
