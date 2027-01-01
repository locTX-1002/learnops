import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const ME = {
  id: "u1",
  email: "ban@learnops.test",
  displayName: "Minh Thư",
  uiLanguage: "vi",
  uiTheme: "system",
  createdAt: "2026-10-01T00:00:00Z",
};

const DASHBOARD = {
  displayName: "Minh Thư",
  errorLogsLast7Days: 0,
  roadmaps: [
    {
      id: "r1",
      title: "DevOps cơ bản",
      templateId: "devops",
      percent: 25,
      doneCount: 1,
      totalCount: 4,
      nextItemId: null,
      nextItemTitle: null,
      weeks: [],
    },
  ],
  studyActivity: {
    currentStreakDays: 3,
    longestStreakDays: 7,
    activeDaysLast84Days: 12,
    actionsLast7Days: 9,
    days: [{ date: "2026-12-29", count: 3 }],
  },
};

test("chân trang app, menu tài khoản có Ôn tập & 3 bài thực hành, và báo ngoại tuyến", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/me", (r) => r.fulfill({ json: ME }));
  await page.route("**/bff/api/dashboard", (r) => r.fulfill({ json: DASHBOARD }));
  await page.route("**/bff/api/review/due**", (r) =>
    r.fulfill({ json: { dueCount: 0, newCount: 0, newRemainingToday: 10, incompleteErrorLogCount: 0, reviewedTodayCount: 0, cards: [] } }),
  );
  await page.route("**/bff/api/today**", (r) =>
    r.fulfill({ json: { dailyGoal: 3, doneToday: 1, streakDays: 2, reviewDueCount: 0, nextItem: null, nextHomework: null } }),
  );

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Hồ sơ" })).toBeVisible();

  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: "Quyền riêng tư" })).toBeVisible();
  const motionBtn = footer.getByRole("button", { name: "Dừng chuyển động" });
  await expect(motionBtn).toBeVisible();
  await motionBtn.click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");

  // Không đè thanh tab đáy trên màn 360px.
  const vw = page.viewportSize()!.width;
  if (vw <= 600) {
    const nav = page.locator("header.app-header nav");
    const link = footer.getByRole("link", { name: "Quyền riêng tư" });
    // Xuống hẳn cuối trang rồi mới đo: WebKit dừng cú cuộn mượt của lần bấm ở trên giữa chừng.
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await expect
      .poll(async () => {
        const [navBox, linkBox] = [await nav.boundingBox(), await link.boundingBox()];
        return navBox && linkBox ? linkBox.y + linkBox.height - navBox.y : null;
      })
      .toBeLessThanOrEqual(1);
  }

  // Menu Tài khoản giữ gọn cho mọi người học (không hiện các phòng lab IT gây rối mắt).
  await page.getByRole("button", { name: "Tài khoản" }).click();
  const menu = page.locator(".app-header .actions-list");
  const menuBox = await menu.boundingBox();
  expect(menuBox && menuBox.x >= 8 && menuBox.x + menuBox.width <= vw - 4).toBeTruthy();
  await expect(menu.getByRole("link", { name: "Ôn tập thẻ" })).toHaveAttribute("href", "/review");
  await expect(menu.getByRole("link", { name: "Tìm dòng lỗi" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: /Điều độ ga tàu/i })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Kính hiển vi HTTP" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Các phòng thực hành IT vẫn mở nhanh qua Ctrl+K.
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog");
  for (const [words, name] of [
    ["dong loi", /Tìm dòng lỗi/],
    ["dieu do", /Điều độ ga tàu/i],
    ["kinh hien vi", /Kính hiển vi HTTP/],
  ] as const) {
    await palette.getByRole("combobox").fill(words);
    await expect(palette.getByRole("option", { name })).toBeVisible();
  }
  await page.keyboard.press("Escape");

  // Báo ngoại tuyến dùng chung vùng role="status".
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    window.dispatchEvent(new Event("offline"));
  });
  await expect(page.getByText(/Thiết bị đang ngoại tuyến/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.getByText(/Thiết bị đang ngoại tuyến/)).toHaveCount(0);

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});
