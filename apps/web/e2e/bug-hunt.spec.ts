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
    const status = page.getByRole("main").getByRole("status");
    await page.getByRole("button", { name: /Dòng 1 / }).click();
    await expect(status).toHaveAttribute("data-tone", "warn");
    await expect(status).toContainText("Chưa đúng");
    await expect(status).toContainText("Dòng 1 chưa phải nguyên nhân gốc");

    // Kiểm khung code dùng hết bề ngang nội dung ở màn rộng
    const viewport = page.viewportSize()!;
    if (viewport.width >= 1000) {
      const ratio = await page.evaluate(() => {
        const main = document.querySelector("main")!;
        const codeBox = main.querySelector('[role="group"]')!;
        const mainStyle = getComputedStyle(main);
        const contentWidth = main.clientWidth - parseFloat(mainStyle.paddingLeft) - parseFloat(mainStyle.paddingRight);
        return codeBox.getBoundingClientRect().width / contentWidth;
      });
      expect(ratio).toBeGreaterThan(0.9);
    }

    // Chạm đúng dòng lỗi (dòng 3: FindAsync thiếu userId)
    await page.getByRole("button", { name: /Dòng 3 / }).click();
    await expect(page.getByText("Bước 2: Chọn cách sửa đúng nhất.")).toBeVisible();
    await expect(status).toHaveAttribute("data-tone", "good");
    await expect(status).toContainText("Đúng");

    // Chọn sai cách sửa trước: phải giữ nguyên thứ tự và báo sai rõ ràng
    const fixLabelsBefore = await page
      .locator("main section button:not([disabled])")
      .allTextContents();
    await page.getByRole("button", { name: /Ẩn mã id khỏi thanh địa chỉ/ }).click();
    await expect(status).toHaveAttribute("data-tone", "warn");
    await expect(status).toContainText("Chưa đúng");
    await expect(status).toContainText("kẻ xấu vẫn có thể gọi thẳng API");
    await expect(page.getByText("Ghi nhớ nhanh")).toBeHidden();
    const fixLabelsAfter = await page
      .locator("main section button:not([disabled])")
      .allTextContents();
    expect(fixLabelsAfter).toEqual(fixLabelsBefore);

    // Chọn cách sửa đúng
    await page.getByRole("button", { name: /Lọc thêm điều kiện n\.UserId/ }).click();
    await expect(status).toHaveAttribute("data-tone", "good");
    await expect(status).toContainText("Đúng");
    await expect(status).toContainText("Chính xác!");
    await expect(page.getByText("Ghi nhớ nhanh")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Tắt đồng hồ & sang câu 2
    await page.getByRole("button", { name: "Tắt đồng hồ" }).click();
    await expect(page.getByRole("button", { name: "Bật đồng hồ" })).toBeVisible();
    await page.getByRole("button", { name: "Câu tiếp theo" }).click();
    await expect(page.getByText("Câu 2/5")).toBeVisible();

    // Màn 360px: dòng code dài ở câu 2 phải cuộn ngang được trong khung và không bị cắt chữ
    if (viewport.width <= 400) {
      const scrollMetrics = await page.evaluate(() => {
        const codeBox = document.querySelector('main [role="group"]') as HTMLElement;
        const canScroll = codeBox.scrollWidth > codeBox.clientWidth;
        const boxRect = codeBox.getBoundingClientRect();
        codeBox.scrollLeft = codeBox.scrollWidth;
        const codes = [...codeBox.querySelectorAll("code")];
        const maxCodeRight = Math.max(...codes.map((el) => el.getBoundingClientRect().right));
        return {
          canScroll,
          boxRight: boxRect.right,
          viewportWidth: window.innerWidth,
          scrollLeftAfter: codeBox.scrollLeft,
          maxCodeRight,
        };
      });
      expect(scrollMetrics.canScroll).toBe(true);
      expect(scrollMetrics.boxRight).toBeLessThanOrEqual(scrollMetrics.viewportWidth + 1);
      expect(scrollMetrics.scrollLeftAfter).toBeGreaterThan(0);
      expect(scrollMetrics.maxCodeRight).toBeLessThanOrEqual(scrollMetrics.boxRight + 1);
    }
  });
}

test("tìm nhanh Ctrl+K có lối tắt tới Tìm dòng lỗi trong 2 phút", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/bug-hunt");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tìm dòng lỗi trong 2 phút");
  // Tiêu đề có sẵn từ máy chủ, còn phím tắt chỉ gắn sau khi trang hydrate xong: bấm lại tới khi ô tìm mở.
  const box = page.getByRole("combobox");
  await expect(async () => {
    if (!(await box.isVisible())) await page.keyboard.press("Control+k");
    await expect(box).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await box.fill("dong loi");
  await expect(page.getByRole("option", { name: /Tìm dòng lỗi trong 2 phút/ })).toBeVisible();
});
