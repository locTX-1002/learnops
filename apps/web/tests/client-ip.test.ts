import { describe, expect, it } from "vitest";
import { resolveClientIp } from "@/server/client-ip";

describe("TC-102 client-ip", () => {
  it("hops = 0 bỏ qua X-Forwarded-For giả và dùng địa chỉ kết nối TCP", () => {
    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, 1.2.3.4",
        remoteAddress: "203.0.113.7",
        trustedProxyHops: 0,
      }),
    ).toBe("203.0.113.7");

    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9",
        remoteAddress: "::ffff:203.0.113.7",
        trustedProxyHops: 0,
      }),
    ).toBe("203.0.113.7");

    expect(
      resolveClientIp({
        forwardedFor: null,
        remoteAddress: "2001:db8:1::10",
        trustedProxyHops: 0,
      }),
    ).toBe("2001:db8:1::10");
  });

  it("hops = 1 lấy phần tử cuối từ bên phải, bỏ qua phần client giả mạo", () => {
    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, 203.0.113.5",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 1,
      }),
    ).toBe("203.0.113.5");

    expect(
      resolveClientIp({
        forwardedFor: "203.0.113.5",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 1,
      }),
    ).toBe("203.0.113.5");

    // Thiếu X-Forwarded-For khi có proxy tin cậy thì không đoán từ địa chỉ TCP của proxy.
    expect(
      resolveClientIp({
        forwardedFor: null,
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 1,
      }),
    ).toBeNull();
  });

  it("hops = 2 đếm đúng từ bên phải kể cả địa chỉ IPv6", () => {
    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, 203.0.113.5, 172.68.1.1",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 2,
      }),
    ).toBe("203.0.113.5");

    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, 2001:db8:1::42, 172.68.1.1",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 2,
      }),
    ).toBe("2001:db8:1::42");

    // Nhiều dòng header X-Forwarded-For được ghép đúng thứ tự nhận.
    expect(
      resolveClientIp({
        forwardedFor: ["9.9.9.9, 203.0.113.5", "172.68.1.1"],
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 2,
      }),
    ).toBe("203.0.113.5");
  });

  it("mốc biên TRUSTED_PROXY_HOPS lớn hơn số phần tử hoặc IP hỏng thì trả null", () => {
    expect(
      resolveClientIp({
        forwardedFor: "203.0.113.5",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 2,
      }),
    ).toBeNull();

    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, 203.0.113.5",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 3,
      }),
    ).toBeNull();

    expect(
      resolveClientIp({
        forwardedFor: "9.9.9.9, khong-phai-ip",
        remoteAddress: "10.0.0.1",
        trustedProxyHops: 1,
      }),
    ).toBeNull();
  });
});
