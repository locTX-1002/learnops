import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";
import type { Page } from "@playwright/test";

const ME = { id: "u1", email: "minh.thu@example.com", displayName: "Minh Thư", uiLanguage: "vi", uiTheme: "light", createdAt: "2026-12-05T03:00:00Z" };
const course = (id: string, title: string, doneCount: number, totalCount: number) => ({
  id, title, status: "studying", nextStep: null, percent: 0, doneCount, totalCount, currentWeek: null, weeks: [],
});

const ACTIVITY_90 = {
  timeZone: "Asia/Ho_Chi_Minh",
  startDate: "2026-10-03",
  endDate: "2026-12-31",
  totalActions: 12,
  activeDays: 3,
  currentStreak: 2,
  longestStreak: 5,
  days: [
    { date: "2026-12-29", count: 3, lessons: 2, reviews: 1, plays: 0 },
    { date: "2026-12-30", count: 4, lessons: 2, reviews: 1, plays: 1 },
    { date: "2026-12-31", count: 5, lessons: 3, reviews: 2, plays: 0 },
  ],
};

async function open(page: Page, roadmaps: object[], activityStatus = 200) {
  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: { roadmaps, errorLogsLast7Days: 0, studyActivity: null } }));
  await page.route("**/bff/api/dashboard/activity*", (route) =>
    activityStatus === 200
      ? route.fulfill({ json: ACTIVITY_90 })
      : route.fulfill({ status: activityStatus, json: { code: "api_unavailable" } }),
  );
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
    await expect(page.getByRole("progressbar", { name: "Fullstack .NET" }).first()).toHaveAttribute("value", "3");
    await expect(page.getByRole("heading", { name: "Nhà ga thành tích 3D" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Nhịp học 90 ngày qua" })).toBeVisible();
    await expect(page.locator("[data-date='2026-12-31']")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("API hoạt động 90 ngày lỗi thì báo trung thực, không vẽ ô giả", async ({ page }) => {
  await open(page, [course("r1", "Fullstack .NET", 3, 40)], 500);
  await expect(page.getByText("Chưa tải được lịch sử học 90 ngày. Bạn thử lại sau nhé.")).toBeVisible();
  await expect(page.locator("[data-date]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
});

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
