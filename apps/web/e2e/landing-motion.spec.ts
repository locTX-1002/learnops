import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from "./support";

test("station rail shows 4 stops, jumps between scenes on click, and stays axe clean", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.ropes")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const rail = page.locator("[data-rope-rail]");
  await expect(rail).toBeVisible();
  await expect(rail.locator("[data-stop]")).toHaveCount(4);
  await expect(rail.locator('[data-stop="0"]')).toHaveAttribute("aria-current", "step");

  await rail.locator('[data-stop="1"]').click();
  await expect(page.getByRole("heading", { name: "Kéo thẳng ra, lỗi nào cũng đọc được." })).toBeVisible({ timeout: 10_000 });
  await expect(rail.locator('[data-stop="1"]')).toHaveAttribute("aria-current", "step");

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});
