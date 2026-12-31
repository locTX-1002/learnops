import { beforeEach, describe, expect, it, vi as vitest } from "vitest";
import { formatWait, parseProblem, problemKey } from "@/features/auth/auth-client";
import {
  compareRepeat,
  meetsRule,
  missingSuggestions,
  passwordLevel,
} from "@/features/auth/password";
import { createPending, restorePending } from "@/features/auth/pending-signup";
import { safeReturnTo } from "@/features/auth/return-to";
import { localeFromBrowser, MESSAGES, resolveLocale, translate, type MessageKey } from "@/i18n";
import { buildContentSecurityPolicy } from "@/server/content-security-policy";
import { fetchWhenAwake, resetWakeupForTest, wakeApi } from "@/server/api-wakeup";

describe("đa ngôn ngữ", () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

  it("vi và en đủ khóa như nhau, không chuỗi trống, cùng chỗ điền", () => {
    const vi = MESSAGES.vi as Record<string, string>;
    const en = MESSAGES.en as Record<string, string>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const key of Object.keys(vi)) {
      expect(vi[key], key).not.toBe("");
      expect(en[key], key).not.toBe("");
      expect(placeholders(en[key]!), key).toEqual(placeholders(vi[key]!));
      // Quy tắc câu chữ của trang mẫu: không dùng gạch dài.
      expect(vi[key]! + en[key]!, key).not.toMatch(/[–—]/);
    }
    expect(vi["landing.stops"]!.split("|")).toHaveLength(12);
    expect(en["landing.stops"]!.split("|")).toHaveLength(12);
  });

  it("TC-54 chuỗi chưa dịch thì hiện tiếng Việt", () => {
    const key: MessageKey = "nav.login";
    const original = MESSAGES.en[key];
    delete MESSAGES.en[key];
    try {
      expect(translate("en", key)).toBe("Đăng nhập");
    } finally {
      MESSAGES.en[key] = original;
    }
  });

  it.each([
    ["vi-VN,vi;q=0.9,en;q=0.8", "vi"],
    ["en-US,en;q=0.9,vi;q=0.8", "en"],
    ["en;q=0.5, VI;q=0.9", "vi"],
    ["fr-FR,vi;q=0.9", "en"],
    ["", "en"],
    [null, "en"],
    ["vi;q=abc", "en"],
  ])("TC-51 trình duyệt gửi %s thì hiện %s", (header, expected) => {
    expect(localeFromBrowser(header)).toBe(expected);
  });

  it("cookie đã chọn thắng trình duyệt, cookie lạ bị bỏ qua", () => {
    expect(resolveLocale("en", "vi")).toBe("en");
    expect(resolveLocale("xx", "vi")).toBe("vi");
  });
});

describe("mật khẩu", () => {
  it.each([
    ["", 0],
    ["Ab1!xyz", 1],
    ["aaaaaaaaaaaa", 1],
    ["abcdefgh", 2],
    ["Abcdefg1", 3],
    ["con meo nho tren cay", 4],
    ["Learn@2026xyz", 4],
  ])("độ mạnh của %j là %i", (value, level) => {
    expect(passwordLevel(value)).toBe(level);
  });

  it("BR-01 mốc 8 ký tự", () => {
    expect(meetsRule("length", "1234567")).toBe(false);
    expect(meetsRule("length", "12345678")).toBe(true);
  });

  it("nhận chữ có dấu, không coi là ký tự đặc biệt", () => {
    expect(missingSuggestions("Đường")).toEqual(["digit", "symbol"]);
    expect(missingSuggestions("đường 1")).toEqual(["upper"]);
  });

  it.each([
    ["abc", "", { state: "empty" }],
    ["abc", "abc", { state: "same" }],
    ["abcd", "ab", { state: "remaining", count: 2 }],
    ["ab", "abcd", { state: "extra", count: 2 }],
    ["abcd", "abX", { state: "differs", position: 3 }],
    ["abcd", "Xbcd", { state: "differs", position: 1 }],
  ])("nhập lại %j so với %j", (password, repeat, expected) => {
    expect(compareRepeat(password, repeat)).toEqual(expected);
  });
});

describe("TC-115 đường dẫn quay lại sau đăng nhập", () => {
  it.each(["/notes/12", "/notes/12?tab=a#x", "/"])("giữ %s", (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    undefined,
    ["/a", "/b"],
    "",
    "notes",
    "https://evil.test",
    "//evil.test",
    "/\\evil.test",
    "\\\\evil.test",
    "/\t/evil.test",
    "/\n/evil.test",
    "/a/..//evil.test",
    "/./\\evil.test",
    "javascript:alert(1)",
    "/bff/auth/logout",
    "/x/../bff/auth/logout",
    "//[",
  ])("bỏ %j", (value) => {
    expect(safeReturnTo(value)).toBe("/dashboard");
  });
});

describe("TC-124 nhớ màn hình chờ mã", () => {
  const now = Date.parse("2026-12-26T10:00:00Z");
  const minutes = (count: number) => count * 60_000;
  const reply = { codeExpiresAt: "2026-12-26T10:15:00Z", resendAvailableAt: "2026-12-26T10:01:00Z" };

  it("trong 15 phút giữ email, đúng mốc 15 phút thì bỏ email, sau 24 giờ thì quên hẳn", () => {
    const raw = JSON.stringify(createPending("a@b.vn", reply, 0, now));
    expect(restorePending(raw, now + minutes(15) - 1)?.email).toBe("a@b.vn");
    expect(restorePending(raw, now + minutes(15))?.email).toBe("");
    expect(restorePending(raw, now + minutes(24 * 60) - 1)?.email).toBe("");
    expect(restorePending(raw, now + minutes(24 * 60))).toBeNull();
  });

  it("đồng hồ máy chạy chậm 10 phút thì đếm ngược vẫn là 60 giây", () => {
    const localNow = now - minutes(10);
    const pending = createPending("a@b.vn", reply, minutes(10), localNow);
    expect(pending.resendAvailableAt - localNow).toBe(60_000);
  });

  it.each([null, "", "{", "null", "[]", '{"email":1}'])("dữ liệu hỏng %j thì coi như chưa có", (raw) => {
    expect(restorePending(raw, now)).toBeNull();
  });
});

describe("lỗi từ BFF", () => {
  it("đọc được trường cần, bỏ thứ sai kiểu, mã lạ có câu dự phòng", () => {
    const parsed = parseProblem(429, { code: "rate_limited", retryAfterSeconds: 37, errors: { email: ["x", 1] } });
    expect(parsed).toEqual({ status: 429, code: "rate_limited", retryAfterSeconds: 37, errors: { email: ["x"] } });
    expect(problemKey(parsed)).toBe("error.rate_limited");
    expect(problemKey(parseProblem(500, "<html>"))).toBe("error.unknown");
    expect(problemKey(parseProblem(418, { code: "toString" }))).toBe("error.unknown");
  });

  it.each([
    [37, "37 giây"],
    [60, "1 phút"],
    [61, "2 phút"],
    [3600, "1 giờ"],
    [86_400, "24 giờ"],
  ])("%i giây viết là %s, luôn làm tròn lên", (seconds, text) => {
    expect(formatWait(seconds, "vi")).toBe(text);
  });
});

describe("CSP", () => {
  it("bản chạy thật không có unsafe, chỉ cho khung Turnstile và YouTube nocookie, nâng https khi web chạy https", () => {
    const policy = buildContentSecurityPolicy({ nonce: "abc", isDev: false, isHttps: true });
    expect(policy).not.toContain("unsafe");
    expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(policy).toContain("media-src 'self' blob:");
    expect(policy).toContain("frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com;");
    expect(policy).not.toContain("youtube.com;");
    expect(policy).not.toContain("i.ytimg.com");
    expect(policy).toContain("upgrade-insecure-requests");
    expect(buildContentSecurityPolicy({ nonce: "abc", isDev: false, isHttps: false })).not.toContain("upgrade");
  });
});

describe("NFR-01 đánh thức API", () => {
  beforeEach(() => {
    resetWakeupForTest();
    vitest.stubEnv("BFF_DATABASE_URL", "postgresql://u:p@localhost/db");
    vitest.stubEnv("BFF_SESSION_KEY", Buffer.alloc(32, 1).toString("base64"));
    vitest.stubEnv("INTERNAL_API_KEY", "k".repeat(32));
    vitest.stubEnv("API_BASE_URL", "http://api.test");
    vitest.stubEnv("APP_BASE_URL", "http://localhost:3000");
    return () => vitest.unstubAllEnvs();
  });

  it("gọi /health tối đa một lần mỗi 5 phút", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return new Response();
    }) as typeof fetch;
    await wakeApi(0, fetchImpl);
    await wakeApi(299_999, fetchImpl);
    expect(calls).toEqual(["http://api.test/health"]);
    await wakeApi(300_000, fetchImpl);
    expect(calls).toHaveLength(2);
  });

  it("API lỗi thì không ném ra ngoài và lần sau thử lại ngay", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      throw new Error("mạng");
    }) as typeof fetch;
    await wakeApi(0, fetchImpl);
    await wakeApi(1, fetchImpl);
    expect(calls).toBe(2);
  });

  it("Render trả 502 lúc API đang tỉnh thì gõ tiếp tới khi API chạy, và mọi nơi cùng chờ một lần gõ", async () => {
    const statuses = [502, 502, 503, 200];
    let calls = 0;
    const fetchImpl = (async () => new Response(null, { status: statuses[calls++] })) as typeof fetch;
    const noWait = async () => {};
    await Promise.all([wakeApi(0, fetchImpl, noWait), wakeApi(0, fetchImpl, noWait)]);
    expect(calls).toBe(4);
    await wakeApi(1, fetchImpl, noWait);
    expect(calls).toBe(4);
  });

  it("lệnh thật chỉ được gửi một lần, sau khi API đã tỉnh", async () => {
    vitest.useFakeTimers();
    const sent: string[] = [];
    const statuses = [502, 200, 204, 204];
    vitest.stubGlobal("fetch", async (url: string) => {
      sent.push(url);
      return new Response(null, { status: statuses[sent.length - 1] });
    });
    try {
      const first = fetchWhenAwake("http://api.test/api/auth/refresh", { method: "POST" });
      await vitest.advanceTimersByTimeAsync(2_000);
      expect((await first).status).toBe(204);
      await fetchWhenAwake("http://api.test/api/me");
    } finally {
      vitest.unstubAllGlobals();
      vitest.useRealTimers();
    }
    expect(sent).toEqual([
      "http://api.test/health",
      "http://api.test/health",
      "http://api.test/api/auth/refresh",
      "http://api.test/api/me",
    ]);
  });
});
