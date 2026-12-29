import {
  allowSoftwareWebGl,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  fakeSession,
  test,
} from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`kính hiển vi HTTP (${colorScheme}): fallback tương tác, axe sạch, không tràn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.goto("/practice/http-microscope");

    await expect(page.getByRole("heading", { name: "Kính hiển vi HTTP và Auth" })).toBeVisible();
    await expect(page.getByTestId("hm-fallback")).toBeVisible();

    // Check 4 scenarios flow in fallback mode
    await page.getByRole("button", { name: "401 Hết phiên" }).click();
    await expect(page.getByText("401 Unauthorized").first()).toBeVisible();
    await page.getByRole("button", { name: /API \.NET/i }).last().click();
    await expect(page.getByText("Gói tin đã dừng trước khi tới trạm này.")).toBeVisible();

    await page.getByRole("button", { name: "400 Thiếu trường" }).click();
    await expect(page.getByText("400 Bad Request").first()).toBeVisible();

    await page.getByRole("button", { name: "409 Lệch version" }).click();
    await expect(page.getByText("409 Conflict").first()).toBeVisible();

    await page.getByRole("button", { name: "201 Hợp lệ" }).click();
    await expect(page.getByText("201 Created").first()).toBeVisible();

    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("chế độ dự đoán lỗi: sai tăng điểm sai, đúng cả 4 mở gói kết quả", async ({ page }) => {
  await fakeSession(page);
  await page.goto("/practice/http-microscope");

  await page.getByRole("button", { name: "Dự đoán lỗi" }).click();
  await expect(page.getByText("Chưa lộ mã").first()).toBeVisible();

  // Select Expired session scenario (hidden code)
  await page.getByRole("button", { name: "Hết phiên" }).click();
  await page.locator('button[data-station="api"]').click();
  await expect(page.getByTestId("hm-score")).toContainText("Sai 1");
  await page.locator('button[data-station="bff"]').click();
  await expect(page.getByTestId("hm-score")).toContainText("Đã đoán đúng 1/4");

  await page.getByRole("button", { name: "Thiếu trường" }).click();
  await page.locator('button[data-station="api"]').click();
  await expect(page.getByTestId("hm-score")).toContainText("Đã đoán đúng 2/4");

  await page.getByRole("button", { name: "Lệch version" }).click();
  await page.locator('button[data-station="db"]').click();
  await expect(page.getByTestId("hm-score")).toContainText("Đã đoán đúng 3/4");

  await page.getByRole("button", { name: "Hợp lệ" }).click();
  await page.locator('button[data-station="db"]').click();
  await expect(page.getByTestId("hm-score")).toContainText("Đã đoán đúng 4/4");
  await expect(page.getByText('"playKey": "http-microscope"')).toBeVisible();
});

test("Ctrl+K mở được Kính hiển vi HTTP và Auth", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/http-microscope");
  await expect(page.getByRole("heading", { name: "Kính hiển vi HTTP và Auth" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const combobox = page.getByRole("combobox", { name: /Tìm lộ trình/i });
  await combobox.fill("kinh hien vi");
  await expect(page.getByRole("option", { name: /Kính hiển vi HTTP/i })).toBeVisible();
});

test("cảnh WebGL 3D dựng canvas thật và bắn gói tin không lỗi", async ({ page }) => {
  await allowSoftwareWebGl(page);
  await fakeSession(page);
  await page.goto("/practice/http-microscope");

  const canvas = page.getByTestId("hm-canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  await page.getByRole("button", { name: "401 Hết phiên" }).click();
  await page.getByRole("button", { name: /Gửi gói tin|Phát lại/ }).click();
  await expect(page.getByText("401 Unauthorized").first()).toBeVisible();
});
