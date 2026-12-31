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
  await expect(page.getByRole("heading", { name: "Chia nhỏ mục tiêu theo tuần, hoặc để AI tạo từ file PDF." })).toBeVisible({ timeout: 10_000 });
  await expect(rail.locator('[data-film-tick="1"]')).toHaveAttribute("aria-current", "step");

  await expectNoSidewaysScroll(page);
  // CI vẽ 3D bằng CPU: phim còn chạy thì axe phải chờ tới gần 60 giây. Dừng phim nhưng không bấm nút, vì nút ở cuối trang làm trang cuộn khỏi cảnh này.
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  await expect(page.getByRole("heading", { name: "Chia nhỏ mục tiêu theo tuần, hoặc để AI tạo từ file PDF." })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "6 khóa học, 15 mini-game và xưởng luyện gõ, viết, nói." })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-film-tick="2"]')).toHaveAttribute("aria-current", "step");

  await page.evaluate(() => {
    const story = document.querySelector<HTMLElement>("[data-film-story]")!;
    scrollTo({ top: story.offsetHeight - innerHeight, behavior: "instant" });
  });
  await expect(page.getByRole("heading", { name: "Học tới đâu, ôn chắc tới đó." })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("link", { name: "Bắt đầu" })).toBeVisible();
  await expect(page.locator('[data-film-tick="3"]')).toHaveAttribute("aria-current", "step");

  await page.getByRole("button", { name: "Dừng chuyển động" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await expect(page.locator(".film-bar-top")).toBeHidden();
});
