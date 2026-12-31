import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`bảng tập viết chữ Hán & Kana (${colorScheme}): vẽ nét, hoàn tác, chấm nét, đổi bộ chữ, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

    await page.goto("/practice/writing");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Luyện viết chữ");
    await expect(page.getByText("1 nét", { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Chưa vẽ gì mà bấm Chấm nét phải báo trống trung thực
    await page.getByRole("button", { name: "Chấm nét" }).click();
    const status = page.getByRole("main").getByRole("status");
    await expect(status).toContainText("Bảng còn trống");

    // Vẽ một nét ngang ngang giữa ô 田 (trùng vị trí chữ 一)
    const canvas = page.locator("canvas[role='img']");
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 10 });
    await page.mouse.up();

    await expect(page.getByText("1 / 1 nét")).toBeVisible();
    await page.getByRole("button", { name: "Chấm nét" }).click();
    const scoreText = (await status.textContent()) ?? "";
    expect(scoreText).toMatch(/Điểm khớp:\s*[1-9]\d*\/100/);
    await expect(status).toContainText("Phủ nét đúng");
    await expect(status).toContainText("Lệch ra ngoài");

    // Hoàn tác & xóa bảng
    await page.getByRole("button", { name: "Hoàn tác nét" }).click();
    await expect(page.getByText("0 / 1 nét")).toBeVisible();

    // Chuyển sang Tự viết (Recall), kiểm ẩn chữ và nút So sánh
    await page.getByRole("button", { name: "Tự viết" }).click();
    await expect(page.getByRole("heading", { level: 2 })).not.toContainText("一");
    await page.getByRole("button", { name: "So sánh" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toContainText("一");
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Chuyển sang bộ Hiragana và Katakana
    await page.getByRole("button", { name: "Hiragana" }).click();
    await expect(page.getByRole("button", { name: "Mẫu mờ" })).toBeVisible();
    await page.getByRole("button", { name: "Mẫu mờ" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toContainText("あ");

    await page.getByRole("button", { name: "Katakana" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toContainText("シ");
    await expect(page.getByText(/phân biệt ツ/)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);
  });
}

test("tìm nhanh Ctrl+K có lối tắt tới Luyện viết chữ", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/writing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Luyện viết chữ");
  const box = page.getByRole("combobox");
  await expect(async () => {
    if (!(await box.isVisible())) await page.keyboard.press("Control+k");
    await expect(box).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await box.fill("tap viet");
  await expect(page.getByRole("option", { name: /Luyện viết chữ/ })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`chữ mẫu và nét mực nổi trên nền ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.goto("/practice/writing");
    const board = page.locator("canvas[role='img']");
    const box = (await board.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 120, { steps: 6 });
    await page.mouse.up();
    /** Độ sáng của điểm đậm nhất trên chữ mẫu và trên nét mực. */
    const brightness = () =>
      board.evaluate((ink) =>
        [ink.previousElementSibling as HTMLCanvasElement, ink as HTMLCanvasElement].map((canvas) => {
          const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
          let at = 0;
          for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > data[at + 3]!) at = i;
          return data[at + 3] === 0 ? null : data[at]!;
        }),
      );
    for (const value of await brightness()) {
      expect(value).not.toBeNull();
      if (colorScheme === "dark") expect(value).toBeGreaterThan(150);
      else expect(value).toBeLessThan(110);
    }
  });
}
