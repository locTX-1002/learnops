import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  mockBff,
  problem,
  stubDestination,
  test,
  user,
} from "./support";

const EMAIL = "ban@learnops.test";
const PASSWORD = "Learn@2026x";
const password = (page: Page) => page.getByLabel("Mật khẩu", { exact: true });
const repeat = (page: Page) => page.getByLabel("Nhập lại mật khẩu");

test("TC-114 bị khóa: nút đặt lại mang sẵn email sang trang quên mật khẩu, email không lên URL", async ({ page }) => {
  await mockBff(page, "login", [problem(423, "locked", { retryAfterSeconds: 900 })]);
  const asked = await mockBff(page, "password-reset", [{ status: 202 }]);
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.getByRole("link", { name: "Đặt lại mật khẩu" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByLabel("Email")).toHaveValue(EMAIL);

  await page.getByRole("button", { name: "Gửi link đặt lại" }).click();
  await expect(page.getByText(`Nếu ${EMAIL} có tài khoản, link đặt lại đã được gửi`)).toBeVisible();
  expect(asked).toEqual([{ email: EMAIL, turnstileToken: "token-1" }]);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  await page.getByRole("button", { name: "Gửi lại hoặc đổi email" }).click();
  await expect(page.getByLabel("Email")).toHaveValue(EMAIL);
});

test("quên mật khẩu: email sai dạng báo tại ô, hết hạn mức email thì báo thời gian chờ", async ({ page }) => {
  const asked = await mockBff(page, "password-reset", [
    problem(429, "email_quota_exhausted", { retryAfterSeconds: 7200 }),
  ]);
  await page.goto("/forgot-password");
  const submit = page.getByRole("button", { name: "Gửi link đặt lại" });
  await page.getByLabel("Email").fill("sai");
  await submit.click();
  await expect(page.getByLabel("Email")).toBeFocused();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  expect(asked).toHaveLength(0);
  await page.getByLabel("Email").fill(EMAIL);
  await expect(page.getByLabel("Email")).not.toHaveAttribute("aria-invalid", "true");
  // Gửi bằng Enter: Firefox còn cuộn tới ô vừa gõ nên bấm nút ngay có lúc trượt ra ngoài.
  await page.getByLabel("Email").press("Enter");
  await expect.poll(() => asked.length).toBe(1);
  await expect(page.getByRole("alert").filter({ hasText: "2 giờ" })).toBeVisible();
});

test("TC-48 đặt mật khẩu mới từ link: mật khẩu lộ thì đổi, xong vào Tổng quan theo tùy chọn tài khoản", async ({
  page,
  context,
}) => {
  await stubDestination(page);
  await mockBff(page, "password-reset/link", [
    { status: 200, body: { email: "ba***@learnops.test", expiresAt: "2026-12-27T00:00:00Z" } },
  ]);
  const completes = await mockBff(page, "password-reset/complete", [
    problem(400, "password_pwned"),
    { status: 200, body: { user: { ...user, uiLanguage: "en", uiTheme: "dark" } } },
  ]);
  await page.goto("/reset-password?token=pr_test");
  await expect(page.getByRole("heading", { name: "Đặt mật khẩu mới" })).toBeVisible();
  await password(page).fill(PASSWORD);
  await repeat(page).fill(PASSWORD);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  const save = page.getByRole("button", { name: "Lưu và đăng nhập" });
  await save.click();
  await expect(password(page)).toHaveAttribute("aria-invalid", "true");
  await expect(password(page)).toBeFocused();
  await password(page).fill("Khac@2026xyz");
  await repeat(page).fill("Khac@2026xyz");
  await save.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(completes[1]).toEqual({ token: "pr_test", password: "Khac@2026xyz" });
  const saved = Object.fromEntries((await context.cookies()).map((cookie) => [cookie.name, cookie.value]));
  expect(saved).toMatchObject({ lang: "en", theme: "dark" });
});

test("TC-49 link đặt lại hết hạn: báo rõ và dẫn sang trang gửi link mới", async ({ page }) => {
  await mockBff(page, "password-reset/link", [problem(410, "link_expired")]);
  await page.goto("/reset-password?token=pr_cu");
  await expect(page.getByRole("heading", { name: "Link này không dùng được" })).toBeVisible();
  await page.getByRole("button", { name: "Gửi email mới" }).click();
  await expect(page.getByRole("heading", { name: "Quên mật khẩu" })).toBeVisible();
});

test("TC-53, TC-97 đang đăng nhập: đổi ngôn ngữ, sáng tối được lưu vào tài khoản theo đúng thứ tự bấm", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === "webkit", "WebKit không gửi cookie Secure qua http://localhost");
  const saved: unknown[] = [];
  await page.route("**/bff/api/me/preferences", async (route) => {
    saved.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await page.goto("/login");
  await page.getByRole("button", { name: /English/ }).click();
  await page.getByRole("button", { name: /Tiếng Việt/ }).click();
  expect(saved).toEqual([]);

  await context.addCookies([
    { name: "__Host-sid", value: "phien-gia", domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
  ]);
  await page.reload();
  await page.getByRole("button", { name: /English/ }).click();
  await page.getByRole("button", { name: "Dark" }).click();
  await page.getByRole("button", { name: "Light" }).click();
  await expect.poll(() => saved).toEqual([{ uiLanguage: "en" }, { uiTheme: "dark" }, { uiTheme: "light" }]);
});
