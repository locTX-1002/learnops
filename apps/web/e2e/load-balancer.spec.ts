import {
  allowSoftwareWebGl,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  fakeSession,
  test,
} from "./support";

const ROUTE = "/practice/load-balancer";

for (const colorScheme of ["light", "dark"] as const) {
  test(`fallback 2D (${colorScheme}): tải trang sạch, bật/tắt 4 thiết bị, axe & không tràn ngang`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.goto(ROUTE);

    await expect(page).toHaveTitle("Điều độ ga tàu HTTP, LearnOps");
    await expect(page.getByRole("heading", { name: "Điều độ ga tàu HTTP" })).toBeVisible();
    await expect(page.getByTestId("lb-fallback-board")).toBeVisible();

    // Start shift & verify keyboard shortcuts 1-4 toggle aria-pressed on the control strip
    await page.getByRole("button", { name: "Bắt đầu ca trực" }).click();
    await expect(page.getByRole("button", { name: "Tạm dừng" })).toBeVisible();

    const controls = page.locator("button[data-prop]");
    const switchBtn = controls.nth(0);
    const cacheBtn = controls.nth(1);
    const indexBtn = controls.nth(2);
    const gateBtn = controls.nth(3);

    await expect(switchBtn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("1");
    await expect(switchBtn).toHaveAttribute("aria-pressed", "true");

    await expect(cacheBtn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("2");
    await expect(cacheBtn).toHaveAttribute("aria-pressed", "true");

    await expect(indexBtn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("3");
    await expect(indexBtn).toHaveAttribute("aria-pressed", "true");

    await expect(gateBtn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("4");
    await expect(gateBtn).toHaveAttribute("aria-pressed", "true");

    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    // Pause via Space (outside button focus)
    await page.getByRole("heading", { name: "Điều độ ga tàu HTTP" }).click();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Tiếp tục" })).toBeVisible();
  });
}

test("tìm nhanh Ctrl+K mở được màn Điều độ ga tàu HTTP", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.goto("/notes");
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();

  await page.keyboard.press("Control+k");
  const combobox = page.getByRole("combobox", { name: "Tìm lộ trình, ghi chú" });
  await combobox.fill("load balancer");
  const hit = page.getByRole("option", { name: /Điều độ ga tàu HTTP/ });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(/\/practice\/load-balancer$/);
});

test("cảnh 3D WebGL thật: vẽ khung đầu tiên, điều khiển mượt, không lỗi CSP/console", async ({
  page,
}) => {
  await allowSoftwareWebGl(page);
  await fakeSession(page);
  await page.goto(ROUTE);

  const canvas = page.getByTestId("lb-canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });

  await page.getByRole("button", { name: "Bắt đầu ca trực" }).click();
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  await page.keyboard.press("3");
  await page.keyboard.press("4");
  await expect(page.locator('button[data-prop="switch"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('button[data-prop="cache"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('button[data-prop="index"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('button[data-prop="ratelimit"]')).toHaveAttribute("aria-pressed", "true");

  // Give WebGL a few frames with active traffic & animated props
  await page.waitForTimeout(400);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});
