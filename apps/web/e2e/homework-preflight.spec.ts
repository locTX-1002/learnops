import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

async function mockHomeworkWithErrors(
  page: Page,
  colorScheme: "light" | "dark",
  errors: object[],
) {
  await page.emulateMedia({ colorScheme });
  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/bff/api/", "");
    if (path === "homeworks/h1") {
      return route.fulfill({
        json: {
          id: "h1",
          weekId: "w1",
          weekPosition: 1,
          weekName: "Truy vấn",
          roadmapId: "r1",
          briefMd: "Viết 3 câu truy vấn có JOIN.",
          hintStartMd: "Bắt đầu từ bảng orders.",
          hintPitfallMd: null,
          sampleMd: null,
          submissionUrl: null,
          submittedAt: null,
          version: 1,
          criteria: [
            { id: "c1", title: "Có dùng JOIN", isMet: false, itemId: "i1", itemTitle: "Nối bảng" },
            { id: "c2", title: "Chạy không lỗi", isMet: false, itemId: null, itemTitle: null },
          ],
        },
      });
    }
    if (path === "error-logs") {
      return route.fulfill({ json: { items: errors, nextCursor: null } });
    }
    if (path === "roadmaps") {
      return route.fulfill({ json: { items: [] } });
    }
    return route.fulfill({ json: {} });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`nhắc lỗi cũ bài tập (${colorScheme}): thu gọn sẵn, tích nhớ qua reload, axe sạch`, async ({ page }) => {
    await mockHomeworkWithErrors(page, colorScheme, [
      { id: "e1", symptom: "Quên điều kiện ON khi JOIN", tags: ["sql"], itemTitle: "Nối bảng", updatedAt: "2026-12-29T00:00:00Z" },
      { id: "e2", symptom: "Thiếu AsNoTracking làm chậm API", tags: ["ef-core"], itemTitle: "Nối bảng", updatedAt: "2026-12-28T00:00:00Z" },
    ]);

    await page.goto("/homeworks/h1");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const region = page.getByRole("region", { name: "Nhắc lỗi cũ trước khi làm bài" });
    const summary = region.locator("summary");
    await expect(summary).toContainText("Lỗi cũ cần tránh trước khi làm bài (2)");
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    await summary.click();
    await expect(region.getByText("Quên điều kiện ON khi JOIN")).toBeVisible();
    await expect(region.getByText("#sql")).toBeVisible();
    await expect(region.getByRole("link", { name: "Xem cách sửa" }).first()).toHaveAttribute("href", "/error-logs/e1");

    const boxes = region.locator('input[type="checkbox"]');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await expect(summary).toContainText("Đã soát 2/2");
    await expect(region.getByRole("status")).toContainText("Bạn đã soát hết các lỗi cũ của tuần này.");
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    await page.reload();
    await expect(page.getByRole("region", { name: "Nhắc lỗi cũ trước khi làm bài" }).locator("summary")).toContainText(
      "Đã soát 2/2",
    );
  });
}

test("nhắc lỗi cũ bài tập: không có lỗi liên quan thì ẩn hoàn toàn", async ({ page }) => {
  await mockHomeworkWithErrors(page, "light", []);
  await page.goto("/homeworks/h1");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Nhắc lỗi cũ trước khi làm bài" })).toHaveCount(0);
});
