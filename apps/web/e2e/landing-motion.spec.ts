import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from "./support";

const film = (page: Page) => page.locator(".film-story video");
const isPlaying = (page: Page) => film(page).evaluate((video: HTMLVideoElement) => !video.paused);

/** Ghi lại mọi lần tải phim. */
function watchDownloads(page: Page) {
  const films: string[] = [];
  page.on("request", (request) => {
    if (/\.(webm|mp4)(\?|$)/.test(request.url())) films.push(request.url());
  });
  return films;
}

test("trang giới thiệu đọc được từ đầu tới cuối: axe sạch, không cuộn ngang, ảnh thật của app hiện đủ", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("LearnOps");
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(3);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  for (const name of [/Kẻ đường ray/, /Thẻ ôn đã lật/, /Sổ tay có mục lục/]) {
    const shot = page.getByRole("img", { name });
    await shot.scrollIntoViewIfNeeded();
    await expect.poll(() => shot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await expectNoAxeViolations(page);
});

test("phim chạy khi đang thấy, cuộn qua thì dừng, cuộn lại thì chạy tiếp, bấm dừng chuyển động thì đứng yên", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => isPlaying(page), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => isPlaying(page)).toBe(false);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => isPlaying(page)).toBe(true);
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  await expect.poll(() => isPlaying(page)).toBe(false);
});

test("máy đặt giảm chuyển động thì chỉ có ảnh tĩnh, không tải phim", async ({ page }) => {
  const films = watchDownloads(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect.poll(() => page.locator(".film-story img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  expect(films).toEqual([]);
});

test("phim tải hỏng thì ảnh tĩnh vẫn ở đó và trang không báo lỗi", async ({ page }) => {
  await page.route(/\.(webm|mp4)(\?|$)/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".film-story img")).toBeVisible();
  await expect(film(page)).toHaveCSS("opacity", "0");
  await expect(page.getByRole("link", { name: "Bắt đầu học" })).toBeVisible();
});
