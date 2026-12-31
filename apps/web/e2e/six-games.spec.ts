import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, mockBff, test } from "./support";

test("rail arcade hub filters cleanly and plays language and engineering mini-games", async ({ page }) => {
  await fakeSession(page);
  await mockBff(page, "me", [{ status: 200, body: { displayName: "An", email: "an@learnops.test", uiLanguage: "vi" } }]);
  await page.goto("/practice/games");

  await expect(page.getByRole("heading", { level: 1, name: "Sảnh trò chơi đường tàu" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);

  // Filter engineering
  await page.getByRole("button", { name: "Kỹ thuật (3)" }).click();
  await expect(page.getByRole("heading", { name: "Tối ưu truy vấn SQL" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ghép toa câu" })).toBeHidden();

  // Launch SQL Optimizer and solve item 1
  await page.locator("article", { hasText: "Tối ưu truy vấn SQL" }).getByRole("button", { name: "Chơi ngay" }).click();
  await expect(page.getByText("840ms")).toBeVisible();
  await page.getByRole("button", { name: /CREATE INDEX ix_orders_user_id/ }).click();
  await expect(page.getByText("9ms")).toBeVisible();
  await expect(page.getByText(/Tối ưu thành công!/)).toBeVisible();

  // Close & test language game (Sentence Switchyard)
  await page.getByRole("button", { name: "Đóng game" }).click();
  await page.getByRole("button", { name: "Ngoại ngữ (3)" }).click();
  await page.locator("article", { hasText: "Ghép toa câu" }).getByRole("button", { name: "Chơi ngay" }).click();
  await page.getByRole("button", { name: /わたし/ }).click();
  await page.getByRole("button", { name: /は/ }).click();
  await page.getByRole("button", { name: /アン/ }).click();
  await page.getByRole("button", { name: /です/ }).click();
  await page.getByRole("button", { name: "Cho tàu chạy" }).click();
  await expect(page.getByText(/Tàu lăn bánh!/)).toBeVisible();
  await expectNoAxeViolations(page);
});
