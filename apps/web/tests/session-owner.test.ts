import { describe, expect, it } from "vitest";
import type { BffRuntime } from "@/server/bff-runtime";
import { generateSessionCookie, hashSessionCookie, SESSION_COOKIE_NAME } from "@/server/session-cookie";
import { handleSessionOwner } from "@/server/session-owner";

const cookie = generateSessionCookie();
const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

function ask(lookup: object | Error, sent: string | null = cookie) {
  const runtime = {
    config: { trustedProxyHops: 1 },
    store: {
      findByCookieHash: async (hash: Buffer) => {
        if (lookup instanceof Error) throw lookup;
        return hash.equals(hashSessionCookie(cookie)) ? lookup : { status: "missing" };
      },
    },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as BffRuntime;
  const headers: HeadersInit = sent ? { cookie: `${SESSION_COOKIE_NAME}=${sent}` } : {};
  return handleSessionOwner(new Request("https://learnops.test/bff/session", { headers }), runtime);
}

describe("GET /bff/session", () => {
  it("trả đúng id tài khoản, không kèm token, không cho lưu đệm", async () => {
    const accessToken = jwt({ sub: "u1", sid: "s1" });
    const response = await ask({ status: "ok", session: { accessToken } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: "u1" });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([
    ["không có cookie", { status: "missing" }, null],
    ["cookie lạ", { status: "ok", session: { accessToken: jwt({ sub: "u1" }) } }, generateSessionCookie()],
    ["dòng phiên hỏng", { status: "corrupted", id: "x" }, cookie],
    ["token không đọc được", { status: "ok", session: { accessToken: "rác" } }, cookie],
  ])("%s thì 401", async (_, lookup, sent) => {
    expect((await ask(lookup, sent)).status).toBe(401);
  });

  it("kho phiên lỗi thì 503, không phải 500 trống", async () => {
    const response = await ask(new Error("DB lỗi"));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "api_unavailable" });
  });
});
