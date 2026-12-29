import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";
import type { Page } from "@playwright/test";

const ME = { id: "u1", email: "minh.thu@example.com", displayName: "Minh Thư", uiLanguage: "vi", uiTheme: "light", createdAt: "2026-12-05T03:00:00Z" };
const course = (id: string, title: string, doneCount: number, totalCount: number) => ({
  id, title, status: "studying", nextStep: null, percent: 0, doneCount, totalCount, currentWeek: null, weeks: [],
});

async function open(page: Page, roadmaps: object[]) {
  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: { roadmaps, errorLogsLast7Days: 0, studyActivity: null } }));
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("link", { name: "Hồ sơ của bạn" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hồ sơ của bạn");
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`hồ sơ (${colorScheme}): thấy tên, ngày tham gia, số bài đã xong và từng khóa đang học`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await open(page, [course("r1", "Fullstack .NET", 3, 40), course("r2", "Tiếng Trung", 4, 12)]);
    const ticket = page.getByRole("region", { name: "Vé hành khách" });
    await expect(ticket).toContainText("Minh Thư");
    await expect(ticket).toContainText("minh.thu@example.com");
    await expect(ticket).toContainText("Lên tàu từ tháng 12 năm 2026");
    await expect(ticket.getByRole("definition")).toHaveText(["2", "7"]);
    await expect(page.getByRole("link", { name: "Tiếng Trung" })).toHaveAttribute("href", "/roadmaps/r2");
    await expect(page.getByRole("progressbar", { name: "Fullstack .NET" })).toHaveAttribute("value", "3");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("chưa có khóa nào thì hồ sơ mời chọn khóa; đổi tên xong vé đổi theo", async ({ page }) => {
  await open(page, []);
  await expect(page.getByRole("link", { name: "Chọn khóa học" })).toHaveAttribute("href", "/roadmaps");
  await page.route("**/bff/api/me/preferences", (route) => route.fulfill({ status: 204 }));
  await page.getByText("Đổi tên hiển thị").click();
  await page.getByRole("textbox", { name: "Tên hiển thị" }).fill("An Bình");
  await page.getByRole("button", { name: "Lưu tên" }).click();
  await expect(page.getByRole("region", { name: "Vé hành khách" })).toContainText("An Bình");
});

test("đăng xuất ngay ở trang hồ sơ thì về trang đăng nhập", async ({ page }) => {
  let logouts = 0;
  await page.route("**/bff/auth/logout", (route) => {
    logouts++;
    return route.fulfill({ status: 204 });
  });
  await open(page, []);
  await page.getByRole("main").getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(logouts).toBe(1);
});
