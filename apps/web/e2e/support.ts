import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

export interface Reply {
  status: number;
  body?: object;
}

/** Turnstile giả: phát token ngay và đếm số lần phát, vì mỗi token chỉ dùng được một lần. */
const FAKE_TURNSTILE = `
  let issued = 0;
  let options;
  const issue = () => setTimeout(() => options.callback("token-" + ++issued), 0);
  window.turnstile = {
    render: (_, given) => { options = given; issue(); return "widget"; },
    reset: issue,
    remove: () => {},
  };
`;

export const test = base.extend<{ page: Page }>({
  page: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (/Content.Security.Policy|hydrat/i.test(message.text())) problems.push(message.text());
    });
    await page.route("https://challenges.cloudflare.com/**", (route) =>
      route.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }),
    );
    await refuseSoftwareWebGl(page);
    await provide(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

/**
 * Trang xin WebGL kèm điều kiện "không vẽ bằng CPU". WebKit bản Linux bỏ qua điều kiện đó, nên trên CI dây 3D
 * chiếm hết CPU và trang ngừng vẽ khung hình. Từ chối thay cho trình duyệt để mọi máy test đều dùng bản tĩnh.
 */
async function refuseSoftwareWebGl(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      options?: { failIfMajorPerformanceCaveat?: boolean },
    ) {
      if (type.includes("webgl") && options?.failIfMajorPerformanceCaveat) return null;
      return original.call(this, type, options);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

/** Test về dây thì cho phép vẽ bằng CPU. */
export async function allowSoftwareWebGl(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
      return original.call(this, type, { ...options, failIfMajorPerformanceCaveat: false });
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

/** Trả lần lượt từng phản hồi; hết danh sách thì lặp lại cái cuối. Trả về các body đã nhận. */
export async function mockBff(page: Page, path: string, replies: Reply[]) {
  const received: Record<string, unknown>[] = [];
  await page.route(`**/bff/auth/${path}`, async (route) => {
    received.push(route.request().postDataJSON() as Record<string, unknown>);
    const reply = replies[Math.min(received.length, replies.length) - 1]!;
    await route.fulfill({ status: reply.status, json: reply.body ?? {} });
  });
  return received;
}

export const problem = (status: number, code: string, extra: object = {}): Reply => ({
  status,
  body: { title: code, status, code, ...extra },
});

export const user = {
  id: "0f4c3a8e-9b1d-4c2e-8f6a-1d2e3f4a5b6c",
  email: "ban@learnops.test",
  displayName: "Minh Thư",
  uiLanguage: "vi",
  uiTheme: "system",
};

export const signupAccepted = (): Reply => ({
  status: 202,
  body: {
    codeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
  },
});

/** Tổng quan cần API thật, nên thay bằng trang trống để chỉ kiểm việc chuyển tới đúng chỗ. */
export async function stubDestination(page: Page, path = "/dashboard") {
  await page.route(
    (url) => url.pathname === path,
    (route) => route.fulfill({ contentType: "text/html", body: "<title>Đích</title>" }),
  );
}

/** within: chỉ quét phần này, cho menu đang mở đè lên phần còn lại của trang. */
export async function expectNoAxeViolations(page: Page, within = "html") {
  // Chờ hiệu ứng vào xong, nếu không axe đo tương phản lúc chữ còn mờ.
  // Bỏ qua phần đang ẩn: hiệu ứng nằm trong mục thu gọn chỉ chạy khi mở mục đó, chờ nó là chờ mãi.
  // Hiệu ứng chạy theo cuộn (mép bảng) cũng không có lúc nào xong.
  await page.evaluate(() =>
    Promise.allSettled(document.querySelectorAll("*").values().filter((e) => e.checkVisibility()).flatMap((e) => e.getAnimations()).filter((a) => a.timeline === document.timeline).map((a) => a.finished)),
  );
  const { violations } = await new AxeBuilder({ page })
    .include(within)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * WebKit không lưu cookie Secure qua http, bản Linux còn bỏ luôn cookie gửi bằng header phụ.
 * Nên Playwright tự tải trang kèm cookie phiên rồi trả lại, trình duyệt nào cũng như nhau.
 */
export async function fakeSession(page: Page) {
  const language = await page.evaluate(() => navigator.language);
  await page.route("**/bff/session", (route) => route.fulfill({ json: { userId: "u1" } }));
  await page.route(
    (url) => !/^\/(bff|_next)\//.test(url.pathname),
    async (route) => {
      // WebKit chỉ thêm accept-language ở tầng mạng, nên ở đây phải tự khai như cấu hình locale.
      const headers = { "accept-language": language, ...route.request().headers(), cookie: "__Host-sid=phien-gia" };
      try {
        await route.fulfill({ response: await route.fetch({ headers }) });
      } catch (error) {
        // Trang chuyển đi thì phần Next tải trước bị hủy giữa chừng, không phải lỗi của ca test.
        if (route.request().isNavigationRequest()) throw error;
      }
    },
  );
}
