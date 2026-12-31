import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, mockBff, test } from "./support";

test("typing suite runs Pinyin, Kana, and English Dictation diff flows cleanly", async ({ page }) => {
  await fakeSession(page);
  await mockBff(page, "me", [{ status: 200, body: { displayName: "An", email: "an@learnops.test", uiLanguage: "vi" } }]);
  await page.goto("/practice/typing");

  await expect(page.getByRole("heading", { level: 1, name: "Luyện gõ" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);

  // Tab 1: pinyin
  await page.getByRole("textbox", { name: "Gõ pinyin" }).fill("ni3 hao3");
  await expect(page.getByText("nǐ hǎo")).toBeVisible();
  await page.getByRole("button", { name: /你好/ }).click();
  await expect(page.getByText(/chọn đúng chữ Hán/)).toBeVisible();

  // Tab 2: kana
  await page.getByRole("tab", { name: "Gõ kana" }).click();
  await page.getByRole("textbox", { name: "Gõ romaji" }).fill("kitte");
  await expect(page.getByText(/khớp từng chữ kana/)).toBeVisible();

  // Tab 3: nghe chép tiếng Anh
  await page.getByRole("tab", { name: "Nghe chép tiếng Anh" }).click();
  await page.getByRole("textbox", { name: "Câu bạn nghe được" }).fill("She check both ticket before the train arrive.");
  await page.getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByText(/gõ thiếu đuôi/)).toBeVisible();
  await expectNoAxeViolations(page);
});
