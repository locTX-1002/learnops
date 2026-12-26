import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, user, type Reply } from "./support";

const NEW_PASSWORD = "Doi@2026moihan";

/** Trả lần lượt từng phản hồi cho mỗi lệnh, hết thì 204. */
async function fakeAccount(page: Page, replies: Record<string, Reply[]> = {}) {
  const calls: { line: string; body: unknown }[] = [];
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    if (route.request().method() === "GET") return route.fulfill({ json: user });
    calls.push({ line: path, body: route.request().postDataJSON() });
    const reply = replies[path]?.shift() ?? { status: 204 };
    return reply.body ? route.fulfill({ status: reply.status, json: reply.body }) : route.fulfill({ status: reply.status });
  });
  return calls;
}

const current = (page: Page) => page.getByLabel("Mật khẩu hiện tại");
async function fillPasswords(page: Page) {
  await current(page).fill("mat-khau-cu");
  await page.getByLabel("Mật khẩu mới").fill(NEW_PASSWORD);
  await page.getByLabel("Nhập lại mật khẩu").fill(NEW_PASSWORD);
}
const change = (page: Page) => page.getByRole("button", { name: "Đổi mật khẩu" }).click();

for (const colorScheme of ["light", "dark"] as const) {
  test(`cài đặt ${colorScheme}: axe sạch, không cuộn ngang, kể cả lúc hỏi lại mật khẩu`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeAccount(page, { "auth/password/change": [problem(403, "reauth_required")] });
    await page.goto("/settings");
    await expect(page.getByText(`Đang đăng nhập bằng ${user.email}.`)).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await fillPasswords(page);
    await change(page);
    await expect(page.getByRole("dialog", { name: "Xác nhận đây là bạn" })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test("TC-205 đổi tên: cắt khoảng trắng, chặn tên trống và quá dài trước khi gửi", async ({ page }) => {
  const calls = await fakeAccount(page);
  await page.goto("/settings");
  const name = page.getByLabel("Tên hiển thị");
  await expect(name).toHaveValue("Minh Thư");
  for (const [value, text] of [["   ", "Nhập tên để LearnOps gọi bạn."], ["a".repeat(51), "đang dài 51 ký tự"]] as const) {
    await name.fill(value);
    await page.getByRole("button", { name: "Lưu tên" }).click();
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

test("TC-60, TC-127 đăng nhập quá 10 phút: hỏi lại mật khẩu, đúng thì tự gửi tiếp, không phải nhập lại", async ({ page }) => {
  const calls = await fakeAccount(page, {
    "auth/password/change": [problem(403, "reauth_required")],
    "auth/reauthenticate": [problem(401, "invalid_credentials"), problem(423, "locked", { retryAfterSeconds: 812 })],
  });
  await page.goto("/settings");
  await fillPasswords(page);
  await change(page);
  const dialog = page.getByRole("dialog", { name: "Xác nhận đây là bạn" });
  const password = dialog.getByLabel("Mật khẩu");
  await expect(password).toBeFocused();
  await password.fill("sai");
  await password.press("Enter");
  await expect(dialog.getByText("Mật khẩu hiện tại không đúng.")).toBeVisible();
  await password.press("Enter");
  await expect(dialog.getByText("Thử lại sau 14 phút.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await password.fill("mat-khau-cu");
  await password.press("Enter");
  await expect(page.getByText("Đã đổi mật khẩu.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(calls.map((call) => call.line)).toEqual([
    "auth/password/change",
    "auth/reauthenticate",
    "auth/reauthenticate",
    "auth/reauthenticate",
    "auth/password/change",
  ]);
});

test("hủy hộp hỏi lại mật khẩu khi đang chờ thì không đổi mật khẩu, các ô còn nguyên", async ({ page }) => {
  const calls = await fakeAccount(page, { "auth/password/change": [problem(403, "reauth_required")] });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/bff/api/auth/reauthenticate", async (route) => {
    await held;
    await route.fulfill({ status: 204 });
  });
  await page.goto("/settings");
  await fillPasswords(page);
  await change(page);
  const dialog = page.getByRole("dialog", { name: "Xác nhận đây là bạn" });
  await dialog.getByLabel("Mật khẩu").fill("mat-khau-cu");
  await dialog.getByRole("button", { name: "Tiếp tục" }).click();
  await dialog.getByRole("button", { name: "Hủy" }).click();
  await expect(dialog).toHaveCount(0);
  const answered = page.waitForResponse("**/bff/api/auth/reauthenticate");
  release();
  await answered;
  await expect(page.getByLabel("Mật khẩu mới")).toHaveValue(NEW_PASSWORD);
  await page.waitForTimeout(300);
  expect(calls.map((call) => call.line)).toEqual(["auth/password/change"]);
});

test("mật khẩu mới đã bị lộ hoặc chưa đủ 8 ký tự thì báo tại ô mật khẩu mới", async ({ page }) => {
  const calls = await fakeAccount(page, { "auth/password/change": [problem(400, "password_pwned")] });
  await page.goto("/settings");
  await current(page).fill("mat-khau-cu");
  await page.getByLabel("Mật khẩu mới").fill("ngan");
  await page.getByLabel("Nhập lại mật khẩu").press("Enter");
  await expect(page.getByLabel("Mật khẩu mới")).toBeFocused();
  expect(calls).toEqual([]);
  await fillPasswords(page);
  await change(page);
  await expect(page.getByText("có trong danh sách đã bị lộ")).toBeVisible();
  await expect(page.getByLabel("Mật khẩu mới")).toBeFocused();
});
