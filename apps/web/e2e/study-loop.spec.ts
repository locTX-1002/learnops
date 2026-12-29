import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const NOW = new Date("2026-12-28T03:00:00Z"); // 10:00 ở Việt Nam

async function openDashboard(page: Page) {
  await page.clock.setFixedTime(NOW);
  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư" } }));
  await page.route("**/bff/api/dashboard", (route) =>
    route.fulfill({
      json: {
        errorLogsLast7Days: 0,
        roadmaps: [
          {
            id: "r1", title: "Fullstack .NET", percent: 50, doneCount: 1, totalCount: 2,
            currentWeek: { id: "w1", position: 1, name: "Nền tảng", items: [{ id: "i1", title: "Viết ERD", status: "todo", version: 1, noteCount: 0, errorLogCount: 0 }] },
            weeks: [{ id: "w1", position: 1, name: "Nền tảng", state: "current", percent: 50, doneCount: 1, totalCount: 2 }],
          },
        ],
        studyActivity: {
          currentStreakDays: 2, longestStreakDays: 5, activeDaysLast84Days: 9, actionsLast7Days: 14,
          days: [{ date: "2026-12-20", count: 4 }, { date: "2026-12-27", count: 1 }, { date: "2026-12-28", count: 9 }],
        },
      },
    }),
  );
  await page.goto("/dashboard");
}

async function openItem(page: Page) {
  await fakeSession(page);
  await page.route("**/bff/api/items/i1", (route) =>
    route.fulfill({
      json: { id: "i1", weekId: "w1", roadmapId: "r1", title: "Viết ERD", descriptionMd: "Vẽ ba bảng.", resourceUrl: null, status: "todo", version: 1, errorLogs: [], notes: [] },
    }),
  );
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: {
        id: "r1", title: "Fullstack .NET", structureVersion: 1, percent: 0, doneCount: 0, totalCount: 1,
        weeks: [{ id: "w1", position: 1, name: null, version: 1, percent: 0, items: [{ id: "i1", title: "Viết ERD", position: 1, status: "todo", version: 1, noteCount: 0, errorLogCount: 0 }] }],
      },
    }),
  );
  await page.goto("/items/i1");
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`bản đồ ngày học và đồng hồ ${colorScheme}: hiện đúng, axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openDashboard(page);
    const map = page.getByRole("img", { name: /12 tuần/ });
    await expect(map).toBeVisible();
    await expect(map.locator("[data-level]")).toHaveCount(84);
    await expect(map.locator("[data-level]").last()).toHaveAttribute("title", "2026-12-28: 9");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await openItem(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Viết ERD");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByText("Đồng hồ tập trung").click();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("đồng hồ tập trung đếm lùi, tạm dừng thì đứng yên, tải lại trang vẫn giữ", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await openItem(page);
  const timer = page.getByRole("region", { name: "Đồng hồ tập trung" });
  await expect(timer.getByText("25:00")).toBeVisible();
  await timer.getByText("Đồng hồ tập trung").click();
  await timer.getByRole("button", { name: "Bắt đầu" }).click();
  await page.clock.runFor(60_000);
  await expect(timer.getByText("24:00")).toBeVisible();
  await timer.getByRole("button", { name: "Tạm dừng" }).click();
  await page.clock.runFor(60_000);
  await expect(timer.getByText("24:00")).toBeVisible();
  await page.reload();
  await expect(timer.getByText("24:00")).toBeVisible();
});
