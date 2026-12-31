import {
  allowSoftwareWebGl,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  fakeSession,
  test,
} from "./support";

const NO_GPU_FIREFOX = "Firefox trên máy CI không có card đồ họa: vẽ bằng CPU quá 20 giây mỗi khung";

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

test("khi trình duyệt không có WebGL thì bảng 2D dự phòng vẫn hiện đúng và điều khiển được", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      options?: object,
    ) {
      if (type.includes("webgl")) return null;
      return original.call(this, type, options);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await fakeSession(page);
  await page.goto(ROUTE);

  await expect(page.getByTestId("lb-canvas")).toHaveCount(0);
  const board = page.getByTestId("lb-fallback-board");
  await expect(board).toBeVisible();
  await expect(board.getByRole("progressbar", { name: "Máy chủ A" })).toBeVisible();
  await expect(board.getByRole("progressbar", { name: "Máy chủ B" })).toBeVisible();
  await expect(board.getByRole("button")).toHaveCount(4);

  await board.getByRole("button", { name: /Cần gạt chia tải/ }).click();
  await expect(board.getByRole("button", { name: /Cần gạt chia tải/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("cuối lượt hiện tổng kết tiếng Việt dễ hiểu, nói rõ đúng mấy, sai ở đâu, vì sao và không lộ JSON", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await fakeSession(page);
  await page.goto(ROUTE);

  await page.getByRole("button", { name: "Bắt đầu ca trực" }).click();
  // Bật chia tải để vượt mượt Đợt 1 rồi để Đợt 2 nghẽn tải do thiếu Đệm Redis.
  await page.keyboard.press("1");
  const resultCard = page.getByTestId("lb-result-card");
  for (let i = 0; i < 45; i++) {
    if (await resultCard.isVisible()) break;
    await page.clock.runFor(1_000);
  }

  await expect(resultCard).toBeVisible();
  await expect(resultCard).toContainText("1/4 đợt");
  await expect(resultCard).toContainText("Đợt 2: Yêu cầu đọc lặp lại dồn dập");
  await expect(resultCard).toContainText("Đệm Redis");
  await expect(resultCard).toContainText("Chưa tới đợt này");
  await expect(resultCard.getByRole("button", { name: "Chơi lại" })).toHaveClass(/\bbutton\b/);

  const rawText = (await resultCard.innerText()) ?? "";
  expect(rawText).not.toMatch(/[{}]/);
  expect(rawText).not.toMatch(/playKey|load-balancer|round-robin-split|redis-cache-shield|db-index-boost|rate-limit-guard|0 đến 99/);

  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test.describe("cảnh 3D", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium" && Boolean(process.env.CI),
    "Máy CI không có card đồ họa: vẽ bằng CPU quá chậm",
  );

  test("cảnh 3D WebGL thật: vẽ khung đầu tiên, điều khiển mượt, không lỗi CSP/console", async ({ page, browserName }) => {
    test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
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

  test("điện thoại 360x740: cảnh 3D nằm trong màn hình đầu, đợt/thời gian chỉ hiện 1 lần, không đè nhau", async ({ page, browserName }) => {
    test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
    await page.setViewportSize({ width: 360, height: 740 });
    await allowSoftwareWebGl(page);
    await fakeSession(page);
    await page.goto(ROUTE);

    const canvas = page.getByTestId("lb-canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });

    const box = (await canvas.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.height).toBeGreaterThanOrEqual(150);
    expect(box.y + box.height).toBeLessThanOrEqual(680);

    await expect(page.getByText(/Đợt 1\/4/)).toHaveCount(1);
    await expect(page.getByText(/\b16s\b/)).toHaveCount(1);

    const layoutIssues = await page.evaluate(() => {
      const canvasRect = document.querySelector('[data-testid="lb-canvas"]')!.getBoundingClientRect();
      const items = [
        ...document.querySelectorAll<HTMLElement>(
          "main button, main a, [data-testid='lb-wave-badge'], [data-testid='lb-hover-chip']",
        ),
      ]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => ({ text: el.innerText.trim() || el.tagName, rect: el.getBoundingClientRect() }));

      const overlaps = (a: DOMRect, b: DOMRect) =>
        a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

      const coveringCanvas = items
        .filter((item) => overlaps(item.rect, canvasRect))
        .map((item) => `covers-canvas:${item.text}`);

      const pairwise: string[] = [];
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (overlaps(items[i]!.rect, items[j]!.rect)) {
            pairwise.push(`overlap:${items[i]!.text}<->${items[j]!.text}`);
          }
        }
      }
      return [...coveringCanvas, ...pairwise];
    });
    expect(layoutIssues).toEqual([]);

    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });

  test("vào rồi ra 3 lần không còn WebGL context hay vòng vẽ cũ; tab ẩn thì ngừng vẽ", async ({ page, browserName }) => {
    test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
    await allowSoftwareWebGl(page);
    await page.addInitScript(() => {
      const contexts: (WebGLRenderingContext | WebGL2RenderingContext)[] = [];
      const pending = new Set<number>();
      let frames = 0;
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        kind: string,
        options?: unknown,
      ) {
        const ctx = origGetContext.call(
          this,
          kind as "2d",
          options as CanvasRenderingContext2DSettings,
        ) as RenderingContext | null;
        const isGl =
          (typeof WebGL2RenderingContext !== "undefined" && ctx instanceof WebGL2RenderingContext) ||
          (typeof WebGLRenderingContext !== "undefined" && ctx instanceof WebGLRenderingContext);
        if (isGl && document.contains(this) && !contexts.includes(ctx)) contexts.push(ctx);
        return ctx;
      } as typeof origGetContext;

      const origRaf = window.requestAnimationFrame.bind(window);
      const origCancel = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        let id = 0;
        id = origRaf((ts) => {
          pending.delete(id);
          frames += 1;
          cb(ts);
        });
        pending.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        pending.delete(id);
        origCancel(id);
      };

      Object.assign(window, {
        liveContexts: () => contexts.filter((gl) => !gl.isContextLost()).length,
        activeRafs: () => pending.size,
        rafFrames: () => frames,
      });
    });

    const liveContexts = () =>
      page.evaluate(() => (window as unknown as { liveContexts: () => number }).liveContexts());
    const activeRafs = () =>
      page.evaluate(() => (window as unknown as { activeRafs: () => number }).activeRafs());
    const rafFrames = () =>
      page.evaluate(() => (window as unknown as { rafFrames: () => number }).rafFrames());

    await fakeSession(page);
    await page.route("**/bff/api/**", (route) =>
      route.fulfill({ json: { items: [], nextCursor: null } }),
    );

    for (let cycle = 1; cycle <= 3; cycle++) {
      if (cycle === 1) {
        await page.goto(ROUTE);
      } else {
        await page.goBack();
      }
      await expect(page.getByTestId("lb-canvas")).toHaveAttribute("data-drawn", "true", {
        timeout: 15_000,
      });
      await page.getByRole("button", { name: "Bắt đầu ca trực" }).click();
      await expect.poll(liveContexts).toBe(1);

      await page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" }).click();
      await expect(page).toHaveURL(/\/notes$/);
      await expect.poll(liveContexts).toBe(0);
      await expect.poll(activeRafs).toBe(0);

      const framesAfterLeave = await rafFrames();
      await page.waitForTimeout(250);
      expect(await rafFrames()).toBe(framesAfterLeave);
    }

    // Kiểm tab ẩn thì ngừng vẽ hẳn, hiện lại thì vẽ tiếp.
    await page.goBack();
    await expect(page.getByTestId("lb-canvas")).toHaveAttribute("data-drawn", "true", {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Bắt đầu ca trực" }).click();
    await page.waitForTimeout(200);

    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(100);
    const hiddenBefore = await rafFrames();
    await page.waitForTimeout(300);
    expect(await rafFrames()).toBe(hiddenBefore);

    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => (await rafFrames()) > hiddenBefore).toBe(true);
  });
});
