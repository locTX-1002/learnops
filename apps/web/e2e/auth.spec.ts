import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  mockBff,
  problem,
  signupAccepted,
  stubDestination,
  test,
  user,
} from "./support";

const EMAIL = "ban@learnops.test";
const PASSWORD = "Learn@2026x";
const password = (page: Page) => page.getByLabel("Mật khẩu", { exact: true });
const repeat = (page: Page) => page.getByLabel("Nhập lại mật khẩu");

async function reachCodeStep(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByRole("button", { name: "Gửi mã xác nhận" }).click();
  await expect(page.getByRole("heading", { name: "Kiểm tra email" })).toBeVisible();
}

async function openLinkForm(page: Page) {
  await mockBff(page, "signup/link", [{ status: 200, body: { email: "ba***@learnops.test", expiresAt: "2026-12-27T00:00:00Z" } }]);
  await page.goto("/signup/set-password?token=sg_test");
  await expect(page.getByRole("heading", { name: "Hoàn tất tài khoản" })).toBeVisible();
}

test("TC-113 đăng ký bằng mã 6 số tới khi vào Tổng quan", async ({ page }) => {
  await stubDestination(page);
  const signups = await mockBff(page, "signup", [signupAccepted()]);
  const codes = await mockBff(page, "signup/verify-code", [
    problem(400, "invalid_code", { attemptsLeft: 4 }),
    { status: 200, body: { completionToken: "ct_test", expiresAt: "2026-12-27T00:00:00Z" } },
  ]);
  const completes = await mockBff(page, "signup/complete", [{ status: 201, body: { user } }]);

  await reachCodeStep(page);
  expect(signups[0]).toEqual({ email: EMAIL, turnstileToken: "token-1", language: "vi" });
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  await page.getByLabel("Mã xác nhận").fill("111111");
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText("Mã không đúng. Còn 4 lần thử.")).toBeVisible();
  await page.getByLabel("Mã xác nhận").fill("482915");
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByRole("heading", { name: "Hoàn tất tài khoản" })).toBeVisible();
  expect(codes[1]).toEqual({ email: EMAIL, code: "482915" });

  await page.getByLabel("Tên hiển thị").fill("  Minh Thư  ");
  await password(page).fill(PASSWORD);
  await repeat(page).fill(PASSWORD);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(completes).toEqual([{ completionToken: "ct_test", displayName: "Minh Thư", password: PASSWORD }]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("TC-119 trang từ link: thấy yêu cầu ngay khi gõ, nút hiện ẩn, chưa đủ thì không gửi", async ({ page }) => {
  const completes = await mockBff(page, "signup/complete", [{ status: 201, body: { user } }]);
  await openLinkForm(page);
  await page.getByLabel("Tên hiển thị").fill("Minh Thư");
  await password(page).fill("abc");
  await expect(page.getByText("Còn thiếu 5 ký tự. Nên thêm chữ hoa, chữ số, ký tự đặc biệt.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Từ 8 ký tự" })).toHaveText("Từ 8 ký tự: chưa đạt");
  const save = page.getByRole("button", { name: "Tạo tài khoản" });
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await save.click({ force: true });
  await expect(password(page)).toBeFocused();

  await password(page).fill(PASSWORD);
  await expect(page.getByRole("listitem").filter({ hasText: "Từ 8 ký tự" })).toHaveText("Từ 8 ký tự: đạt");
  await expect(save).toHaveAttribute("aria-disabled", "false");
  await repeat(page).fill("Learn@2025");
  await expect(page.getByText("Hai lần nhập khác nhau từ ký tự thứ 10.")).toBeVisible();
  await save.click();
  await expect(repeat(page)).toBeFocused();
  expect(completes).toHaveLength(0);

  const reveal = page.getByRole("button", { name: "Hiện mật khẩu" });
  await expect(reveal).toHaveAttribute("aria-pressed", "false");
  await reveal.click();
  await expect(reveal).toHaveAttribute("aria-pressed", "true");
  await expect(password(page)).toHaveAttribute("type", "text");
  await expect(repeat(page)).toHaveAttribute("type", "text");
});

test("TC-204 tên trống hoặc quá 50 ký tự: báo tại ô tên, không gửi", async ({ page }) => {
  const completes = await mockBff(page, "signup/complete", [{ status: 201, body: { user } }]);
  await openLinkForm(page);
  await password(page).fill(PASSWORD);
  await repeat(page).fill(PASSWORD);
  const save = page.getByRole("button", { name: "Tạo tài khoản" });
  for (const [name, message] of [
    ["   ", "Bạn muốn LearnOps gọi bạn là gì?"],
    ["a".repeat(51), "Tên tối đa 50 ký tự, đang dài 51 ký tự."],
  ] as const) {
    await page.getByLabel("Tên hiển thị").fill(name);
    await save.click();
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByLabel("Tên hiển thị")).toBeFocused();
  }
  expect(completes).toHaveLength(0);
});

test("mật khẩu đã lộ: báo tại ô mật khẩu, gõ lại thì hết báo", async ({ page }) => {
  await mockBff(page, "signup/complete", [problem(400, "password_pwned")]);
  await openLinkForm(page);
  await page.getByLabel("Tên hiển thị").fill("Minh Thư");
  await password(page).fill("Password1!");
  await repeat(page).fill("Password1!");
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  const message = page.getByText("Mật khẩu này từng bị lộ trên mạng");
  await expect(message).toBeVisible();
  await expect(password(page)).toBeFocused();
  await password(page).press("End");
  await password(page).pressSequentially("z");
  await expect(message).toBeHidden();
});

test("TC-78 link hết hạn cho gửi email mới, email đã có tài khoản thì mời đăng nhập", async ({ page }) => {
  await mockBff(page, "signup/link", [problem(409, "already_registered"), problem(410, "link_expired")]);
  await page.goto("/signup/set-password?token=sg_cu");
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Link hoặc mã này đã hết hạn hoặc đã dùng rồi.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Gửi email mới" }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

test("TC-120 gửi lại đếm ngược 60 giây rồi mới bấm được, token chống bot không dùng lại", async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const signups = await mockBff(page, "signup", [signupAccepted()]);
  await reachCodeStep(page);
  await expect(page.getByText(/thư mục spam/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Gửi lại sau \d+ giây/ })).toBeDisabled();
  await page.clock.fastForward("01:02");
  await page.getByRole("button", { name: "Gửi lại email" }).click();
  await expect(page.getByText("Bạn dùng mã trong email mới nhất nhé.")).toBeVisible();
  expect(signups.map((body) => body.turnstileToken)).toEqual(["token-1", "token-2"]);
});

test("TC-124 mở lại trong 15 phút còn màn chờ, quá 15 phút thì hỏi lại email", async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await mockBff(page, "signup", [signupAccepted()]);
  await reachCodeStep(page);
  await page.clock.fastForward("05:00");
  await page.reload();
  await expect(page.getByText(EMAIL)).toBeVisible();
  await expect(page.getByLabel("Mã xác nhận")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveCount(0);

  await page.clock.fastForward("11:00");
  await page.reload();
  await expect(page.getByLabel("Mã xác nhận")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("");
  await expect(page.getByText(EMAIL)).toHaveCount(0);
});

test("chữ gõ trước khi JavaScript chạy xong vẫn còn và gửi đi được", async ({ page }) => {
  await stubDestination(page);
  const logins = await mockBff(page, "login", [{ status: 200, body: { user } }]);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/**/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/login", { waitUntil: "commit" });
  await page.getByLabel("Email").fill(EMAIL);
  await password(page).fill(PASSWORD);
  release();
  // Nút này chỉ phản ứng khi React đã chạy.
  await expect(async () => {
    await page.getByRole("button", { name: "Hiện mật khẩu" }).click();
    await expect(password(page)).toHaveAttribute("type", "text", { timeout: 500 });
  }).toPass();
  await expect(page.getByLabel("Email")).toHaveValue(EMAIL);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(logins[0]).toMatchObject({ email: EMAIL, password: PASSWORD });
});

test("BR-46 đăng nhập: chỉ kiểm chống bot sau khi máy chủ yêu cầu", async ({ page }) => {
  await stubDestination(page);
  const logins = await mockBff(page, "login", [
    problem(401, "invalid_credentials"),
    problem(401, "invalid_credentials", { turnstileRequired: true }),
    { status: 200, body: { user } },
  ]);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await password(page).fill("sai");
  const submit = page.getByRole("button", { name: "Đăng nhập" });
  for (const count of [1, 2, 3]) {
    await submit.click();
    await expect.poll(() => logins.length).toBe(count);
    if (count < 3) await expect(submit).toHaveAttribute("aria-busy", "false");
  }
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(logins.map((body) => body.turnstileToken)).toEqual([null, null, "token-1"]);
});

test("TC-03a bị khóa thì báo thời gian chờ", async ({ page }) => {
  await mockBff(page, "login", [problem(423, "locked", { retryAfterSeconds: 841 })]);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByText("Thử lại sau 15 phút.")).toBeVisible();
  await expectNoAxeViolations(page);
});

test("TC-53, TC-97 đăng nhập thì dùng ngôn ngữ và sáng tối lưu trong tài khoản", async ({ page, context }) => {
  await stubDestination(page);
  await mockBff(page, "login", [{ status: 200, body: { user: { ...user, uiLanguage: "en", uiTheme: "dark" } } }]);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const saved = Object.fromEntries((await context.cookies()).map((cookie) => [cookie.name, cookie.value]));
  expect(saved).toMatchObject({ lang: "en", theme: "dark" });
});

for (const [returnTo, destination] of [
  ["/notes/12?tab=a", "/notes/12"],
  ["https://evil.test", "/dashboard"],
  ["//evil.test", "/dashboard"],
] as const) {
  test(`TC-115 returnTo=${returnTo} về ${destination}`, async ({ page }) => {
    await stubDestination(page, destination);
    await mockBff(page, "login", [{ status: 200, body: { user } }]);
    await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    await page.getByLabel("Email").fill(EMAIL);
    await password(page).fill(PASSWORD);
    await page.getByRole("button", { name: "Đăng nhập" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
    expect(new URL(page.url()).hostname).toBe("localhost");
  });
}

test("NFR-08 đăng nhập chỉ bằng bàn phím", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari mặc định không Tab tới link và nút");
  await stubDestination(page);
  await mockBff(page, "login", [{ status: 200, body: { user } }]);
  await page.goto("/login");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Tới nội dung chính" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.keyboard.type(EMAIL);
  await page.keyboard.press("Tab");
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/dashboard$/);
});
