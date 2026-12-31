import { expect, expectNoSidewaysScroll, fakeSession, test } from "./support";

// Các chỗ người mới từng bị kẹt khi đi thử trọn luồng.

test("trang giới thiệu: màn đầu có ngay nút Bắt đầu, không phải cuộn", async ({ page }) => {
  await page.goto("/");
  const start = page.getByRole("main").getByRole("link", { name: "Bắt đầu" }).first();
  await expect(start).toHaveAttribute("href", "/signup");
  await expect(start).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll(page);
});

test("tìm dòng lỗi: đồng hồ đứng yên cho tới lần chọn đầu tiên", async ({ page }) => {
  await page.clock.install();
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/bug-hunt");
  await expect(page.getByText("Đồng hồ chỉ chạy khi bạn chọn dòng đầu tiên.")).toBeVisible();
  await page.clock.runFor(5_000);
  await expect(page.getByText("02:00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Dòng 1 / }).click();
  await page.clock.runFor(3_000);
  await expect(page.getByText("01:57", { exact: true })).toBeVisible();
});

test("luyện nói: máy không có giọng đọc thì nút Nghe mờ đi, nút ghi âm không bị đẩy xuống", async ({ page }) => {
  await page.addInitScript(() => {
    let voices: { lang: string }[] = [{ lang: "en-US" }];
    const target = new EventTarget();
    Object.defineProperty(window, "speechSynthesis", {
      value: Object.assign(target, { getVoices: () => voices, speak() {}, cancel() {} }),
    });
    Object.assign(window, {
      dropVoices: () => {
        voices = [{ lang: "vi-VN" }];
        target.dispatchEvent(new Event("voiceschanged"));
      },
    });
  });
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/speaking");
  const step2 = page.locator("#sp-step2");
  await expect(step2).toBeVisible();
  const listen = page.locator('section[aria-labelledby="sp-step1"] button').first();
  await expect(listen).toBeEnabled();
  const top = () => step2.evaluate((heading) => heading.getBoundingClientRect().top + scrollY);
  const before = await top();
  await page.evaluate(() => (window as unknown as { dropVoices: () => void }).dropVoices());
  await expect(listen).toBeDisabled();
  expect(Math.abs((await top()) - before)).toBeLessThan(2);
});
