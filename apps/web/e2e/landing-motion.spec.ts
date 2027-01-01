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
  await expect(page.getByRole("heading", { name: "Mỗi tuần một chặng, mở ra là biết học gì." })).toBeVisible({ timeout: 10_000 });
  await expect(rail.locator('[data-film-tick="1"]')).toHaveAttribute("aria-current", "step");

  await expectNoSidewaysScroll(page);
  // CI vẽ 3D bằng CPU: phim còn chạy thì axe phải chờ tới gần 60 giây. Dừng phim nhưng không bấm nút, vì nút ở cuối trang làm trang cuộn khỏi cảnh này.
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  await expect(page.getByRole("heading", { name: "Mỗi tuần một chặng, mở ra là biết học gì." })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Học xong là bắt tay vào làm ngay." })).toBeVisible({ timeout: 10_000 });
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

test("cuộn qua hết đoạn phim thì thôi vẽ, cuộn ngược lên thì vẽ tiếp", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.addInitScript(() => {
    let draws = 0;
    Object.assign(window, { drawCount: () => draws });
    for (const name of ["drawElements", "drawArrays"] as const) {
      const original = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
      WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        draws++;
        return original.apply(this, args);
      } as never;
    }
  });
  await page.goto("/");
  await expect(page.locator("canvas.film-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });
  const count = () => page.evaluate(() => (window as unknown as { drawCount: () => number }).drawCount());
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect(page.locator("[data-film-story]")).not.toBeInViewport();
  await page.waitForTimeout(500);
  const resting = await count();
  await page.waitForTimeout(700);
  expect(await count()).toBe(resting);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(count).toBeGreaterThan(resting);
});
