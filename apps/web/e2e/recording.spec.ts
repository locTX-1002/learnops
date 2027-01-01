import { expect, fakeSession, test } from "./support";

// Micro ảo của Chromium: ghi âm chạy thật qua header Permissions-Policy, không giả getUserMedia.
test.use({
  launchOptions: async ({ browserName }, provide) =>
    provide(browserName === "chromium" ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : {}),
});

test("luyện nói: bấm ghi âm thì thu được tiếng và nghe lại được", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Chỉ Chromium có micro ảo.");
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/speaking");
  const stop = page.getByRole("button", { name: "Dừng ghi âm" });
  await expect(async () => {
    if (!(await stop.isVisible())) await page.getByRole("button", { name: "Bắt đầu ghi âm" }).click();
    await expect(stop).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.waitForTimeout(1_200);
  await stop.click();
  const playback = page.locator("audio#sp-playback");
  await expect(playback).toBeVisible();
  await expect.poll(() => playback.evaluate((audio: HTMLAudioElement) => audio.readyState)).toBeGreaterThan(0);
  await expect(page.getByText(/Chưa được cấp quyền microphone/)).toBeHidden();
});
