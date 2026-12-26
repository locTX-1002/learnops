import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  generateSessionCookie,
  hashSessionCookie,
  readSessionCookieFromHeader,
  serializeClearSessionCookie,
  serializeSessionCookie,
  SESSION_COOKIE_NAME,
} from "@/server/session-cookie";

describe("TC-55 session-cookie", () => {
  it("sinh cookie ngẫu nhiên 32 byte dạng base64url và chỉ băm SHA-256 khi lưu DB", () => {
    const c1 = generateSessionCookie();
    const c2 = generateSessionCookie();

    expect(c1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(c2).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(c1).not.toBe(c2);

    const hash = hashSessionCookie(c1);
    expect(hash).toHaveLength(32);
    expect(hash.equals(createHash("sha256").update(c1, "utf8").digest())).toBe(true);
    expect(hash.toString("utf8")).not.toBe(c1);
  });

  it("đặt đúng thuộc tính __Host-learnops_session, HttpOnly, Secure, SameSite=Lax, Path=/ và không Domain", () => {
    const value = generateSessionCookie();
    const header = serializeSessionCookie(value, 600);

    expect(header).toContain(`${SESSION_COOKIE_NAME}=${value}`);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).toContain("Max-Age=600");
    expect(header.toLowerCase()).not.toContain("domain=");
  });

  it("xóa cookie giữ đủ cờ bảo mật và không có Domain", () => {
    const header = serializeClearSessionCookie();

    expect(header).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header.toLowerCase()).not.toContain("domain=");
  });

  it("đọc đúng tên cookie giữa nhiều cookie khác và từ chối định dạng sai", () => {
    const valid = generateSessionCookie();
    const header = `other=1; fake_${SESSION_COOKIE_NAME}=abc; ${SESSION_COOKIE_NAME}=${valid}; lang=vi`;

    expect(readSessionCookieFromHeader(header)).toBe(valid);
    expect(readSessionCookieFromHeader(`other=1; ${SESSION_COOKIE_NAME}=ngan`)).toBeNull();
    expect(readSessionCookieFromHeader(`other=1; fake_${SESSION_COOKIE_NAME}=${valid}`)).toBeNull();
    expect(readSessionCookieFromHeader(null)).toBeNull();
    expect(readSessionCookieFromHeader("")).toBeNull();
  });
});
