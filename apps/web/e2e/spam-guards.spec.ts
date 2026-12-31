import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const UUID_NOTE = "11111111-1111-4111-8111-111111111111";
const UUID_ERR = "22222222-2222-4222-8222-222222222222";
const UUID_HW = "33333333-3333-4333-8333-333333333333";

test("trang đăng nhập 360px: nút Dừng chuyển động không đè link Quyền riêng tư", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/login");
  const privacy = page.getByRole("link", { name: "Quyền riêng tư" });
  const toggle = page.getByRole("button", { name: /Dừng chuyển động|Bật chuyển động/ });
  await expect(privacy).toBeVisible();
  await expect(toggle).toBeVisible();

  const pBox = await privacy.boundingBox();
  const tBox = await toggle.boundingBox();
  expect(pBox).not.toBeNull();
  expect(tBox).not.toBeNull();
  const overlaps =
    pBox!.x < tBox!.x + tBox!.width &&
    pBox!.x + pBox!.width > tBox!.x &&
    pBox!.y < tBox!.y + tBox!.height &&
    pBox!.y + pBox!.height > tBox!.y;
  expect(overlaps).toBe(false);
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("header & dropdown tài khoản: có khoảng hở dọc, bóng đổ và gap >= 8px trên 360px", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/notes");

  const trigger = page.getByRole("button", { name: "Tài khoản" });
  await expect(trigger).toBeVisible();

  if (page.viewportSize()!.width <= 400) {
    const search = page.getByRole("button", { name: /Tìm nhanh/ });
    const sBox = await search.boundingBox();
    const aBox = await trigger.boundingBox();
    expect(aBox!.x - (sBox!.x + sBox!.width)).toBeGreaterThanOrEqual(7.5);
  }

  await trigger.click();
  const list = page.locator(".app-header .actions-list");
  await expect(list).toBeVisible();
  const tBox = await trigger.boundingBox();
  const lBox = await list.boundingBox();
  expect(lBox!.y - (tBox!.y + tBox!.height)).toBeGreaterThanOrEqual(6);
  const shadow = await list.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(shadow).not.toBe("none");
});

test("chống spam bấm đúp: review grade cùng tick chỉ gửi 1 POST", async ({ page }) => {
  await fakeSession(page);
  let gradePosts = 0;
  await page.route("**/bff/api/review/due**", (route) =>
    route.fulfill({
      json: {
        dueCount: 1,
        newCount: 1,
        newRemainingToday: 10,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 0,
        cards: [
          {
            sourceType: "error_log",
            sourceId: UUID_ERR,
            sourceKey: "",
            version: null,
            state: "new",
            title: "Timeout DB",
            prompt: "Nguyên nhân timeout?",
            answer: "Thiếu index.",
            contextTitle: null,
            nextReviewAt: null,
            previewIntervals: {
              again: { value: 580, unit: "minute" },
              hard: { value: 1, unit: "day" },
              good: { value: 3, unit: "day" },
              easy: { value: 16, unit: "day" },
            },
          },
        ],
      },
    }),
  );
  await page.route("**/bff/api/review/grade**", async (route) => {
    gradePosts += 1;
    await new Promise((r) => setTimeout(r, 250));
    await route.fulfill({
      json: {
        card: {
          sourceType: "error_log",
          sourceId: UUID_ERR,
          sourceKey: "",
          version: 1,
          state: "review",
          nextReviewAt: new Date(Date.now() + 86400000 * 3).toISOString(),
          interval: { value: 3, unit: "day" },
        },
        dueCount: 0,
        newCount: 0,
        newRemainingToday: 9,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 1,
      },
    });
  });

  await page.goto("/review");
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  const goodBtn = page.locator("button", { hasText: "Nhớ" }).first();
  await expect(goodBtn).toBeVisible();
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.includes("Nhớ"));
    for (let i = 0; i < 6; i++) {
      btn?.click();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true }));
    }
  });
  await page.waitForTimeout(450);
  expect(gradePosts).toBe(1);
});

test("chống spam xóa ghi chú và thử lại logout xóa banner lỗi cũ", async ({ page }) => {
  await fakeSession(page);
  let noteDeletes = 0;
  let logoutCalls = 0;
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**/bff/api/notes/${UUID_NOTE}`, async (route) => {
    if (route.request().method() === "DELETE") {
      noteDeletes += 1;
      await new Promise((r) => setTimeout(r, 300));
      return route.fulfill({ json: { batchId: "b1", items: [] } });
    }
    return route.fulfill({
      json: { id: UUID_NOTE, title: "Ghi chú QA", contentMd: "abc", version: 1, updatedAt: new Date().toISOString() },
    });
  });
  await page.route("**/bff/auth/logout", async (route) => {
    logoutCalls += 1;
    await new Promise((r) => setTimeout(r, 250));
    if (logoutCalls === 1) return route.fulfill({ status: 500, json: { status: 500, code: "api_unavailable" } });
    return route.fulfill({ status: 204 });
  });

  await page.goto(`/notes/${UUID_NOTE}`);
  await page.getByRole("button", { name: /Thao tác với/i }).click();
  const deleteBtn = page.getByRole("button", { name: "Xóa" });
  await expect(deleteBtn).toBeVisible();
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Xóa");
    for (let i = 0; i < 6; i++) btn?.click();
  });
  await page.waitForTimeout(450);
  expect(noteDeletes).toBe(1);
  await expect(page).toHaveURL(/\/notes$/);

  await expect(page.getByRole("button", { name: "Tài khoản" })).toBeVisible();
  const logoutAlert = page.getByRole("banner").getByRole("alert");
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(logoutAlert).toBeVisible();
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(logoutAlert).toHaveCount(0);
  await page.waitForURL(/\/login$/);
  expect(logoutCalls).toBe(2);
});

test("chống spam xóa nhật ký lỗi và nộp/xóa bài tập", async ({ page }) => {
  await fakeSession(page);
  let errDeletes = 0;
  let hwSubmits = 0;
  let hwDeletes = 0;
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**/bff/api/error-logs/${UUID_ERR}`, async (route) => {
    if (route.request().method() === "DELETE") {
      errDeletes += 1;
      await new Promise((r) => setTimeout(r, 300));
      return route.fulfill({ json: { batchId: "b2", items: [] } });
    }
    return route.fulfill({
      json: {
        id: UUID_ERR,
        symptom: "Lỗi QA",
        rootCauseMd: "Nguyên nhân",
        fixMd: "Cách sửa",
        tags: [],
        version: 1,
        updatedAt: new Date().toISOString(),
      },
    });
  });
  await page.route(`**/bff/api/homeworks/${UUID_HW}/submit`, async (route) => {
    hwSubmits += 1;
    await new Promise((r) => setTimeout(r, 300));
    return route.fulfill({
      json: {
        id: UUID_HW,
        roadmapId: "r1",
        weekId: "w1",
        weekPosition: 1,
        weekName: "Tuần 1",
        briefMd: "Mô tả",
        criteria: [{ id: "c1", title: "Xong", isMet: true }],
        submissionUrl: "https://example.com/pr/1",
        submittedAt: new Date().toISOString(),
        version: 2,
      },
    });
  });
  await page.route(`**/bff/api/homeworks/${UUID_HW}`, async (route) => {
    if (route.request().method() === "DELETE") {
      hwDeletes += 1;
      await new Promise((r) => setTimeout(r, 300));
      return route.fulfill({ json: { batchId: "b3", items: [] } });
    }
    return route.fulfill({
      json: {
        id: UUID_HW,
        roadmapId: "r1",
        weekId: "w1",
        weekPosition: 1,
        weekName: "Tuần 1",
        briefMd: "Mô tả",
        criteria: [{ id: "c1", title: "Xong", isMet: true }],
        submissionUrl: "https://example.com/pr/1",
        submittedAt: null,
        version: 1,
      },
    });
  });

  await page.goto(`/error-logs/${UUID_ERR}`);
  await page.getByRole("button", { name: /Thao tác với/i }).click();
  await expect(page.getByRole("button", { name: "Xóa" })).toBeVisible();
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Xóa");
    for (let i = 0; i < 6; i++) btn?.click();
  });
  await page.waitForTimeout(450);
  expect(errDeletes).toBe(1);

  await page.goto(`/homeworks/${UUID_HW}`);
  await expect(page.getByRole("button", { name: "Nộp bài" })).toBeVisible();
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Nộp bài");
    for (let i = 0; i < 6; i++) btn?.click();
  });
  await page.waitForTimeout(450);
  expect(hwSubmits).toBe(1);

  await page.getByRole("button", { name: /Thao tác với/i }).click();
  await expect(page.getByRole("button", { name: "Xóa" })).toBeVisible();
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Xóa");
    for (let i = 0; i < 6; i++) btn?.click();
  });
  await page.waitForTimeout(450);
  expect(hwDeletes).toBe(1);
});

test("trang 404 có lối về Tổng quan và settings gửi đúng Accept-Language", async ({ page }) => {
  await fakeSession(page);
  const acceptLangs: string[] = [];
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/bff/api/me/preferences", async (route) => {
    acceptLangs.push(route.request().headers()["accept-language"] ?? "");
    return route.fulfill({ json: { uiLanguage: "en" } });
  });
  await page.route("**/bff/api/me", (route) =>
    route.fulfill({ json: { id: "u1", email: "qa@learnops.test", displayName: "Minh Thư", uiLanguage: "vi", uiTheme: "light", status: "active" } }),
  );

  await page.goto("/khong-ton-tai-qa");
  await expect(page.getByRole("link", { name: "Tổng quan" })).toHaveAttribute("href", "/dashboard");

  await page.goto("/settings");
  await page.getByRole("button", { name: "English" }).click();
  await page.waitForTimeout(200);
  expect(acceptLangs[0]).toBe("en");
});
