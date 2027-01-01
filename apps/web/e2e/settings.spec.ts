import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, user, type Reply } from "./support";

const NEW_PASSWORD = "Doi@2026moihan";

/** Trả lần lượt từng phản hồi cho mỗi lệnh, hết thì 204. */
async function fakeAccount(page: Page, replies: Record<string, Reply[]> = {}) {
  const calls: { line: string; body: unknown }[] = [];
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    if (route.request().method() === "GET") {
      if (path === "me/sessions") {
        return route.fulfill({
          json: {
            items: [
              {
                id: "s-1",
                userAgent: "Chrome 130 on Windows",
                ip: "10.0.0.1",
                createdAt: "2026-12-28T00:00:00Z",
                lastSeenAt: "2026-12-28T02:00:00Z",
                isCurrent: true,
              },
            ],
          },
        });
      }
      return route.fulfill({ json: user });
    }
    calls.push({ line: path, body: route.request().postDataJSON() });
    const reply = replies[path]?.shift() ?? { status: 204 };
    return reply.body ? route.fulfill({ status: reply.status, json: reply.body }) : route.fulfill({ status: reply.status });
  });
  return calls;
}

const current = (page: Page) => page.getByLabel("Mật khẩu hiện tại");
/** Mở mục đang thu gọn. Tên mục "Đổi mật khẩu" trùng tên nút gửi nên tìm theo dòng tiêu đề của mục. */
const unfold = (page: Page, title: string) => page.locator("summary", { hasText: title }).click();
async function fillPasswords(page: Page) {
  if (!(await current(page).isVisible())) await unfold(page, "Đổi mật khẩu");
  await current(page).fill("mat-khau-cu");
  await page.getByLabel("Mật khẩu mới").fill(NEW_PASSWORD);
  await page.getByLabel("Nhập lại mật khẩu").fill(NEW_PASSWORD);
}
const change = (page: Page) => page.getByRole("button", { name: "Đổi mật khẩu" }).click();

for (const colorScheme of ["light", "dark"] as const) {
  test(`cài đặt ${colorScheme}: axe sạch, không cuộn ngang, kể cả lúc báo lỗi`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeAccount(page, { "auth/password/change": [problem(423, "locked", { retryAfterSeconds: 812 })] });
    await page.goto("/settings");
    await expect(page.getByText(`Đang đăng nhập bằng ${user.email}.`)).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await fillPasswords(page);
    await change(page);
    await expect(page.getByText("Thử lại sau 14 phút.")).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test("TC-205 đổi tên: cắt khoảng trắng, chặn tên trống và quá dài trước khi gửi", async ({ page }) => {
  const calls = await fakeAccount(page);
  await page.goto("/settings");
  const name = page.getByLabel("Tên hiển thị");
  await expect(name).toBeHidden();
  await unfold(page, "Đổi tên hiển thị");
  await expect(name).toHaveValue("Minh Thư");
  for (const [value, text] of [["   ", "Bạn muốn LearnOps gọi bạn là gì?"], ["a".repeat(51), "đang dài 51 ký tự"]] as const) {
    await name.fill(value);
    // Gửi bằng Enter: Firefox còn đang cuộn tới ô vừa gõ, bấm nút ngay lúc đó thì trượt.
    await name.press("Enter");
    await expect(page.getByText(text)).toBeVisible();
    await expect(name).toBeFocused();
  }
  expect(calls).toEqual([]);
  await name.fill("  Lộc ");
  await page.getByRole("button", { name: "Lưu tên" }).click();
  await expect(page.getByText("Đã lưu tên.")).toBeVisible();
  expect(calls).toEqual([{ line: "me/preferences", body: { displayName: "Lộc" } }]);
});

test("TC-52 đổi ngôn ngữ và nền tối ở Cài đặt không mất chữ đang gõ, có lưu vào tài khoản", async ({ page }) => {
  const calls = await fakeAccount(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/settings");
  await unfold(page, "Đổi mật khẩu");
  await current(page).fill("dang-go");
  await page.getByRole("group", { name: "Nền sáng hoặc tối" }).getByRole("button", { name: "Nền tối" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("group", { name: "Ngôn ngữ" }).getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("Current password")).toHaveValue("dang-go");
  await expect.poll(() => calls.map((call) => call.body)).toEqual([{ uiTheme: "dark" }, { uiLanguage: "en" }]);
});

test("TC-50 đổi mật khẩu: sai mật khẩu cũ báo tại ô, đúng thì xóa các ô và báo xong", async ({ page }) => {
  const wrong = problem(400, "validation_failed", { errors: { currentPassword: ["Mật khẩu hiện tại không đúng."] } });
  const calls = await fakeAccount(page, { "auth/password/change": [wrong] });
  await page.goto("/settings");
  await fillPasswords(page);
  await change(page);
  await expect(page.getByText("Mật khẩu hiện tại không đúng.")).toBeVisible();
  await expect(current(page)).toBeFocused();
  await expect(page.getByLabel("Mật khẩu mới")).toHaveValue(NEW_PASSWORD);
  await change(page);
  await expect(page.getByText("Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.")).toBeFocused();
  for (const label of ["Mật khẩu hiện tại", "Mật khẩu mới", "Nhập lại mật khẩu"]) {
    await expect(page.getByLabel(label)).toHaveValue("");
  }
  expect(calls[1]).toEqual({
    line: "auth/password/change",
    body: { currentPassword: "mat-khau-cu", newPassword: NEW_PASSWORD },
  });
});

test("TC-60 đăng nhập quá 10 phút: tự xác thực lại bằng mật khẩu vừa gõ, chỉ gõ một lần", async ({ page }) => {
  const calls = await fakeAccount(page, { "auth/password/change": [problem(403, "reauth_required")] });
  await page.goto("/settings");
  await fillPasswords(page);
  await change(page);
  await expect(page.getByText("Đã đổi mật khẩu.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const body = { currentPassword: "mat-khau-cu", newPassword: NEW_PASSWORD };
  expect(calls).toEqual([
    { line: "auth/password/change", body },
    { line: "auth/reauthenticate", body: { password: "mat-khau-cu" } },
    { line: "auth/password/change", body },
  ]);
});

test("TC-60, TC-127 xác thực lại không được thì báo ngay tại trang, giữ các ô và không gửi lệnh đổi lần nữa", async ({ page }) => {
  const expired = () => problem(403, "reauth_required");
  const calls = await fakeAccount(page, {
    "auth/password/change": [expired(), expired(), expired(), expired()],
    "auth/reauthenticate": [problem(401, "invalid_credentials"), problem(423, "locked", { retryAfterSeconds: 812 })],
  });
  await page.goto("/settings");
  await fillPasswords(page);
  await change(page);
  await expect(page.getByText("Mật khẩu hiện tại không đúng.")).toBeVisible();
  await expect(current(page)).toBeFocused();
  await change(page);
  await expect(page.getByText("Thử lại sau 14 phút.")).toBeVisible();
  await expect(page.getByLabel("Mật khẩu mới")).toHaveValue(NEW_PASSWORD);
  await expect(page).toHaveURL(/\/settings$/);
  const step = ["auth/password/change", "auth/reauthenticate"];
  expect(calls.map((call) => call.line)).toEqual([...step, ...step]);

  // Máy chủ vẫn đòi xác thực sau khi đã xác thực: báo lỗi rồi dừng, không lặp mãi.
  await change(page);
  await expect
    .poll(() => calls.map((call) => call.line))
    .toEqual([...step, ...step, ...step, "auth/password/change"]);
  await expect(page.getByRole("button", { name: "Đổi mật khẩu" })).toBeEnabled();
  await expect(page.getByText("Có lỗi")).toBeVisible();
  expect(calls).toHaveLength(7);
});

test("mật khẩu mới đã bị lộ hoặc chưa đủ 8 ký tự thì báo tại ô mật khẩu mới", async ({ page }) => {
  const calls = await fakeAccount(page, { "auth/password/change": [problem(400, "password_pwned")] });
  await page.goto("/settings");
  await unfold(page, "Đổi mật khẩu");
  await current(page).fill("mat-khau-cu");
  await page.getByLabel("Mật khẩu mới").fill("ngan");
  await page.getByLabel("Nhập lại mật khẩu").press("Enter");
  await expect(page.getByLabel("Mật khẩu mới")).toBeFocused();
  expect(calls).toEqual([]);
  await fillPasswords(page);
  await change(page);
  await expect(page.getByText("từng bị lộ trên mạng")).toBeVisible();
  await expect(page.getByLabel("Mật khẩu mới")).toBeFocused();
});
