import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from "./support";

test("film rail shows 4 shots, updates timecode on jump, and stays axe clean", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.film-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const rail = page.locator("[data-film-rail]");
  await expect(rail).toBeVisible();
  await expect(rail.locator("[data-film-tick]")).toHaveCount(4);
  await expect(rail.locator('[data-film-tick="0"]')).toHaveAttribute("aria-current", "step");
  await expect(rail.locator("[data-film-timecode]")).toHaveText("01 / 04");

  await rail.locator('[data-film-tick="1"]').click();
  await expect(page.getByRole("heading", { name: "Mỗi lỗi sai là một đoạn ray." })).toBeVisible({ timeout: 10_000 });
  await expect(rail.locator('[data-film-tick="1"]')).toHaveAttribute("aria-current", "step");
  await expect(rail.locator("[data-film-timecode]")).toHaveText("02 / 04");

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("film transitions cleanly through train and dawn finale and respects data-motion=off", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.film-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  await page.evaluate(() => {
    const story = document.querySelector<HTMLElement>("[data-film-story]")!;
    scrollTo({ top: (story.offsetHeight - innerHeight) * 0.67, behavior: "instant" });
  });
  await expect(page.getByRole("heading", { name: "Từng tuần là một nhà ga." })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("[data-film-timecode]")).toHaveText("03 / 04");

  await page.evaluate(() => {
    const story = document.querySelector<HTMLElement>("[data-film-story]")!;
    scrollTo({ top: story.offsetHeight - innerHeight, behavior: "instant" });
  });
  await expect(page.getByRole("heading", { name: "Bắt đầu hành trình." })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("link", { name: "Bắt đầu" })).toBeVisible();
  await expect(page.locator("[data-film-timecode]")).toHaveText("04 / 04");

  await page.getByRole("button", { name: "Dừng chuyển động" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await expect(page.locator(".film-bar-top")).toBeHidden();
});
