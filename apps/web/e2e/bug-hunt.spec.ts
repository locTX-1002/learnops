import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`tìm dòng lỗi 2 phút (${colorScheme}): soi sai, chọn đúng dòng, chọn cách sửa, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

    await page.goto("/practice/bug-hunt");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tìm dòng lỗi trong 2 phút");
    await expect(page.getByText("Câu 1/5")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Chạm dòng sai trước để kiểm phản hồi giải thích
    await page.getByRole("button", { name: /Dòng 1 / }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Dòng 1 chưa phải nguyên nhân gốc");

    // Chạm đúng dòng lỗi (dòng 3: FindAsync thiếu userId)
    await page.getByRole("button", { name: /Dòng 3 / }).click();
    await expect(page.getByText("Bước 2: Chọn cách sửa đúng nhất.")).toBeVisible();

    // Chọn cách sửa đúng
    await page.getByRole("button", { name: /Lọc thêm điều kiện n\.UserId/ }).click();
    await expect(page.getByText("Ghi nhớ nhanh")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Tắt đồng hồ & sang câu 2
    await page.getByRole("button", { name: "Tắt đồng hồ" }).click();
    await expect(page.getByRole("button", { name: "Bật đồng hồ" })).toBeVisible();
    await page.getByRole("button", { name: "Câu tiếp theo" }).click();
    await expect(page.getByText("Câu 2/5")).toBeVisible();
  });
}

test("tìm nhanh Ctrl+K có lối tắt tới Tìm dòng lỗi trong 2 phút", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/bug-hunt");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tìm dòng lỗi trong 2 phút");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("dong loi");
  await expect(page.getByRole("option", { name: /Tìm dòng lỗi trong 2 phút/ })).toBeVisible();
});
