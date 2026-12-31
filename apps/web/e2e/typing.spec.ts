import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, mockBff, test } from "./support";

test("typing suite runs Pinyin, Kana, and English Dictation diff flows cleanly", async ({ page }) => {
  await fakeSession(page);
  await mockBff(page, "me", [{ status: 200, body: { displayName: "An", email: "an@learnops.test", uiLanguage: "vi" } }]);
  await page.goto("/practice/typing");

  await expect(page.getByRole("heading", { level: 1, name: "Luyện gõ đa ngôn ngữ" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);

  // Tab 1: Pinyin Rail Typer
  await page.getByLabel("Ô nhập Pinyin").fill("ni3 hao3");
  await expect(page.getByText("nǐ hǎo")).toBeVisible();
  await page.getByRole("button", { name: /你好/ }).click();
  await expect(page.getByText(/Chính xác!/)).toBeVisible();

  // Tab 2: Kana Typing Express
  await page.getByRole("tab", { name: /Kana Typing Express/ }).click();
  await page.getByLabel("Ô nhập Romaji").fill("kitte");
  await expect(page.getByText(/Chuẩn xác!/)).toBeVisible();

  // Tab 3: English Dictation & Diff
  await page.getByRole("tab", { name: /English Dictation/ }).click();
  await page.getByLabel("Ô gõ câu nghe được").fill("She check both ticket before the train arrive.");
  await page.getByRole("button", { name: /Kiểm tra/ }).click();
  await expect(page.getByText(/Phát hiện nuốt đuôi/)).toBeVisible();
  await expectNoAxeViolations(page);
});
