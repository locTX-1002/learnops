import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("next.config security headers", () => {
  it("tắt X-Powered-By và gắn đủ header bảo mật nền cho mọi trang", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.headers).toBeTypeOf("function");

    const rules = await nextConfig.headers!();
    const globalRule = rules.find((rule) => rule.source === "/:path*");
    expect(globalRule).toBeDefined();

    const byKey = new Map(globalRule!.headers.map((h) => [h.key.toLowerCase(), h.value]));
    expect(byKey.get("x-content-type-options")).toBe("nosniff");
    expect(byKey.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(byKey.get("strict-transport-security")).toBe("max-age=31536000");
    expect(byKey.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(byKey.get("permissions-policy")).toBe("camera=(), microphone=(self), geolocation=(), payment=(), usb=()");
  });

  it("TC-130 đặt Referrer-Policy: no-referrer cho /signup/set-password và /reset-password sau rule chung", async () => {
    const rules = await nextConfig.headers!();
    const globalIndex = rules.findIndex((rule) => rule.source === "/:path*");
    expect(globalIndex).toBeGreaterThanOrEqual(0);

    for (const target of ["/signup/set-password", "/reset-password"]) {
      const idx = rules.findIndex((rule) => rule.source === target);
      expect(idx).toBeGreaterThan(globalIndex);
      const referrer = rules[idx]!.headers.find(
        (h) => h.key.toLowerCase() === "referrer-policy",
      );
      expect(referrer?.value).toBe("no-referrer");
    }
  });
});
