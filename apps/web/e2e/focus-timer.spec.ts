import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

async function mockItemPage(page: Page, colorScheme: "light" | "dark" = "light") {
  await page.emulateMedia({ colorScheme });
  await fakeSession(page);
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: { id: "r1", title: "Backend .NET", structureVersion: 1, percent: null, doneCount: 0, totalCount: 0, weeks: [] },
    }),
  );
  await page.route("**/bff/api/items/i1", (route) =>
    route.fulfill({
      json: {
        id: "i1",
        weekId: "w1",
        roadmapId: "r1",
        title: "Quan hệ một-nhiều",
        descriptionMd: "Nội dung bài học mẫu để kiểm tra bố cục một dòng.",
        resourceUrl: "https://example.com/lesson",
        status: "todo",
        version: 1,
        notes: [],
        errorLogs: [],
      },
    }),
  );
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`đồng hồ tập trung (${colorScheme}): giữ một dòng khi thu gọn, chọn mốc, âm báo tắt sẵn, axe sạch`, async ({ page }) => {
    await mockItemPage(page, colorScheme);
    await page.goto("/items/i1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quan hệ một-nhiều");

    const summary = page.locator("summary", { hasText: "Đồng hồ tập trung" });
    await expect(summary).toBeVisible();
    await expect(summary).toContainText("25:00");

    const lectureY = (await page.getByText("Nội dung bài học mẫu để kiểm tra bố cục một dòng.").boundingBox())!.y;
    expect(lectureY).toBeLessThan(450);
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    await summary.click();
    await expect(page.getByRole("button", { name: "15p", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "25p", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "45p", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nghỉ 5p", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nghỉ 15p", exact: true })).toBeVisible();

    const soundBtn = page.getByRole("button", { name: "Âm báo: Tắt" });
    await expect(soundBtn).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: "15p", exact: true }).click();
    await expect(summary).toContainText("15:00");
    await page.getByRole("button", { name: "45p", exact: true }).click();
    await expect(summary).toContainText("45:00");

    await soundBtn.click();
    await expect(page.getByRole("button", { name: "Âm báo: Bật" })).toHaveAttribute("aria-pressed", "true");
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    await page.reload();
    await page.locator("summary", { hasText: "Đồng hồ tập trung" }).click();
    await expect(page.getByRole("button", { name: "Âm báo: Bật" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("summary", { hasText: "Đồng hồ tập trung" })).toContainText("45:00");
  });
}

test("đồng hồ tập trung: xong phiên 15p tự đếm 1 phiên và giữ lại sau khi tải lại trang", async ({ page }) => {
  await mockItemPage(page, "light");
  await page.addInitScript(() => {
    if (localStorage.getItem("learnops.focusTimer.v1")) return;
    const endsAtMs = Date.now() + 1200;
    localStorage.setItem(
      "learnops.focusTimer.v1",
      JSON.stringify({ mode: "focus15", remainingSec: 2, running: true, endsAtMs }),
    );
  });

  await page.goto("/items/i1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quan hệ một-nhiều");
  const timerRegion = page.getByRole("region", { name: "Đồng hồ tập trung" });
  await expect(timerRegion.getByRole("status")).toContainText("Hết giờ rồi");
  const summary = timerRegion.locator("summary");
  await expect(summary).toContainText("1 phiên");
  await expectNoSidewaysScroll(page);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quan hệ một-nhiều");
  await expect(page.getByRole("region", { name: "Đồng hồ tập trung" }).locator("summary")).toContainText("1 phiên");
});

test("đồng hồ tập trung: phiên kết thúc ngày hôm trước không bị cộng vào hôm nay", async ({ page }) => {
  await mockItemPage(page, "light");
  await page.addInitScript(() => {
    if (localStorage.getItem("learnops.focusTimer.v1")) return;
    const yesterdayEndsAtMs = Date.now() - 86_400_000;
    localStorage.setItem(
      "learnops.focusTimer.v1",
      JSON.stringify({ mode: "focus15", remainingSec: 2, running: true, endsAtMs: yesterdayEndsAtMs }),
    );
  });

  await page.goto("/items/i1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quan hệ một-nhiều");
  const timerRegion = page.getByRole("region", { name: "Đồng hồ tập trung" });
  const summary = timerRegion.locator("summary");
  await expect(summary).toContainText("00:00");
  await expect(summary).not.toContainText("1 phiên");

  await summary.click();
  await expect(timerRegion).toContainText("Hôm nay: 0 phiên");
});
