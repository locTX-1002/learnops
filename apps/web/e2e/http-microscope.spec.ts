import {
  allowSoftwareWebGl,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  fakeSession,
  test,
} from "./support";

const NO_GPU_FIREFOX = "Firefox trên máy CI không có card đồ họa: vẽ bằng CPU quá 20 giây mỗi khung";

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

test("chế độ dự đoán lỗi: sai tăng điểm sai, đúng cả 4 hiện tổng kết dễ hiểu không lộ JSON", async ({ page }) => {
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

  const summary = page.getByTestId("hm-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("4/4");
  await expect(summary).toContainText("3/4");
  await expect(summary).toContainText("1");
  await expect(summary).toContainText("401 Hết phiên");
  await expect(summary).toContainText("API .NET");
  await expect(summary).toContainText("BFF");
  await expect(summary).toContainText("BFF hạ rào chắn");

  const summaryText = await summary.innerText();
  expect(summaryText).not.toMatch(/playKey|valid-201|expired-401|"results"/i);
  await expect(page.getByText('"playKey"')).toHaveCount(0);
});

test("Ctrl+K mở được Kính hiển vi HTTP và Auth", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/http-microscope");
  await expect(page.getByRole("heading", { name: "Kính hiển vi HTTP và Auth" })).toBeVisible();
  // Chờ trang hydrate xong (hm-fallback chỉ hiện sau useEffect) để listener Ctrl+K đã gắn.
  await expect(page.getByTestId("hm-fallback")).toBeVisible();
  await page.keyboard.press("Control+k");
  const combobox = page.getByRole("combobox", { name: /Tìm lộ trình/i });
  await combobox.fill("kinh hien vi");
  await expect(page.getByRole("option", { name: /Kính hiển vi HTTP/i })).toBeVisible();
});

test("cảnh WebGL 3D dựng canvas thật và bắn gói tin không lỗi", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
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

test("màn hình 360x740: cảnh 3D nằm trong màn đầu, không đè nhau", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await page.setViewportSize({ width: 360, height: 740 });
  await allowSoftwareWebGl(page);
  await fakeSession(page);
  await page.goto("/practice/http-microscope");

  const canvas = page.getByTestId("hm-canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(canvasBox!.y).toBeGreaterThanOrEqual(0);
  expect(canvasBox!.height).toBeGreaterThanOrEqual(160);
  // 680px = 740px trừ thanh điều hướng đáy 60px trên màn hẹp.
  expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(680);

  const controls = page.locator('main button, main [role="status"]');
  const count = await controls.count();
  const boxes: Array<{ label: string; x: number; y: number; width: number; height: number }> = [];
  for (let i = 0; i < count; i++) {
    const el = controls.nth(i);
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (!box || box.width === 0 || box.height === 0) continue;
    boxes.push({ label: (await el.innerText()).trim() || `#${i}`, ...box });
  }

  const overlaps = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) => {
    const iw = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const ih = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return iw > 1 && ih > 1;
  };

  for (const box of boxes) {
    expect(overlaps(box, canvasBox!), `${box.label} không được che cảnh 3D`).toBe(false);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlaps(boxes[i]!, boxes[j]!), `${boxes[i]!.label} và ${boxes[j]!.label} không được đè nhau`).toBe(false);
    }
  }

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("dọn dẹp WebGL khi vào/ra 3 lần và ngừng vẽ khi tab ẩn", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await allowSoftwareWebGl(page);
  // Đặt probe sau allowSoftwareWebGl để bắt đúng context WebGL thật mà scene nhận.
  await page.addInitScript(() => {
    const probe = {
      contexts: [] as WebGLRenderingContext[],
      drawCalls: 0,
      rafCalls: 0,
    };
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
      const ctx = originalGetContext.call(this, type as "2d", options);
      if (ctx && typeof type === "string" && type.includes("webgl")) {
        const gl = ctx as WebGLRenderingContext;
        if (!probe.contexts.includes(gl)) {
          probe.contexts.push(gl);
          const origClear = gl.clear.bind(gl);
          gl.clear = (mask: number) => {
            probe.drawCalls += 1;
            return origClear(mask);
          };
          const origDrawElements = gl.drawElements.bind(gl);
          gl.drawElements = (mode: number, count: number, glType: number, offset: number) => {
            probe.drawCalls += 1;
            return origDrawElements(mode, count, glType, offset);
          };
        }
      }
      return ctx;
    } as typeof HTMLCanvasElement.prototype.getContext;

    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      probe.rafCalls += 1;
      return origRaf(cb);
    };

    (window as unknown as { __hmProbe: typeof probe }).__hmProbe = probe;
  });

  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/http-microscope");

  const canvas = page.getByTestId("hm-canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const initialDraws = await page.evaluate(() => (window as unknown as { __hmProbe: { drawCalls: number } }).__hmProbe.drawCalls);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __hmProbe: { drawCalls: number } }).__hmProbe.drawCalls))
    .toBeGreaterThan(initialDraws);

  // Mô phỏng ẩn tab: scene phải hủy vòng lặp và ngừng gọi vẽ.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(100);
  const hiddenSnap = await page.evaluate(() => {
    const p = (window as unknown as { __hmProbe: { drawCalls: number; rafCalls: number } }).__hmProbe;
    return { drawCalls: p.drawCalls, rafCalls: p.rafCalls };
  });
  await page.waitForTimeout(350);
  const hiddenAfter = await page.evaluate(() => {
    const p = (window as unknown as { __hmProbe: { drawCalls: number; rafCalls: number } }).__hmProbe;
    return { drawCalls: p.drawCalls, rafCalls: p.rafCalls };
  });
  expect(hiddenAfter.drawCalls).toBe(hiddenSnap.drawCalls);
  expect(hiddenAfter.rafCalls).toBe(hiddenSnap.rafCalls);

  // Hiện lại tab: cảnh tiếp tục vẽ bình thường.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __hmProbe: { drawCalls: number } }).__hmProbe.drawCalls))
    .toBeGreaterThan(hiddenAfter.drawCalls);

  // Vào rồi rời trang 3 lần trong cùng một tab (SPA).
  for (let i = 0; i < 3; i++) {
    await page.getByRole("link", { name: "Ghi chú" }).click();
    await page.waitForURL("**/notes");
    // Chờ React gỡ canvas khỏi DOM để cleanup Effect chắc chắn đã chạy.
    await expect(page.getByTestId("hm-canvas")).toHaveCount(0);

    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __hmProbe: { contexts: WebGLRenderingContext[] } }).__hmProbe.contexts.filter(
                (c) => !c.isContextLost(),
              ).length,
          ),
        { timeout: 5_000 },
      )
      .toBe(0);

    const totalContexts = await page.evaluate(
      () => (window as unknown as { __hmProbe: { contexts: WebGLRenderingContext[] } }).__hmProbe.contexts.length,
    );

    await page.waitForTimeout(100);
    const snap = await page.evaluate(() => {
      const p = (window as unknown as { __hmProbe: { drawCalls: number; rafCalls: number } }).__hmProbe;
      return { drawCalls: p.drawCalls, rafCalls: p.rafCalls };
    });
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => {
      const p = (window as unknown as { __hmProbe: { drawCalls: number; rafCalls: number } }).__hmProbe;
      return { drawCalls: p.drawCalls, rafCalls: p.rafCalls };
    });
    expect(after.drawCalls).toBe(snap.drawCalls);
    expect(after.rafCalls).toBe(snap.rafCalls);

    if (i < 2) {
      await page.goBack();
      await page.waitForURL("**/practice/http-microscope");
      await expect(page.getByTestId("hm-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });
      const backState = await page.evaluate(() => {
        const p = (window as unknown as { __hmProbe: { contexts: WebGLRenderingContext[] } }).__hmProbe;
        return {
          total: p.contexts.length,
          live: p.contexts.filter((c) => !c.isContextLost()).length,
        };
      });
      expect(backState.live).toBe(1);
    } else {
      expect(totalContexts).toBe(3);
    }
  }
});
