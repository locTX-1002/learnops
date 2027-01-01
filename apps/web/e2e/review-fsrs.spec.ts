import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const CARD_1 = {
  sourceType: "error_log" as const,
  sourceId: "err-1",
  sourceKey: "",
  version: null,
  state: "new" as const,
  title: "Quên await khi gọi ToListAsync",
  prompt: "Vì sao biến `users` lại có kiểu `Task<List<User>>` thay vì `List<User>`?",
  answer: "Bạn chưa thêm `await` trước `ToListAsync()`.\n\n```csharp\nvar users = await db.Users.ToListAsync();\n```",
  contextTitle: "Async/Await trong C#",
  nextReviewAt: null,
  previewIntervals: {
    again: { value: 10, unit: "minute" as const },
    hard: { value: 1, unit: "day" as const },
    good: { value: 3, unit: "day" as const },
    easy: { value: 7, unit: "day" as const },
  },
};

const CARD_2 = {
  sourceType: "ai_question" as const,
  sourceId: "q-2",
  sourceKey: "",
  version: 3,
  state: "review" as const,
  title: "Mục đích của chỉ mục cơ sở dữ liệu",
  prompt: "Thêm index ở cột `email` giúp truy vấn `WHERE email = ?` nhanh hơn như thế nào?",
  answer: "Cơ sở dữ liệu tra theo cấu trúc cây B-Tree thay vì quét toàn bộ bảng.",
  contextTitle: "PostgreSQL cơ bản",
  nextReviewAt: "2026-12-28T00:00:00Z",
  previewIntervals: {
    again: { value: 10, unit: "minute" as const },
    hard: { value: 2, unit: "day" as const },
    good: { value: 5, unit: "day" as const },
    easy: { value: 12, unit: "day" as const },
  },
};

async function setupReviewMocks(
  page: Page,
  options?: {
    cards?: (typeof CARD_1 | typeof CARD_2)[];
    dueCount?: number;
    newCount?: number;
    newRemainingToday?: number;
    incompleteErrorLogCount?: number;
    reviewedTodayCount?: number;
    gradeStatus?: number;
    gradeCode?: string;
  },
) {
  const state = {
    dueCalls: [] as string[],
    gradeQueries: [] as string[],
    grades: [] as { sourceType: string; sourceId: string; sourceKey: string; rating: number; version: number | null }[],
    dueCount: options?.dueCount ?? 4,
    newCount: options?.newCount ?? 6,
    newRemainingToday: options?.newRemainingToday ?? 9,
    incompleteErrorLogCount: options?.incompleteErrorLogCount ?? 2,
    reviewedTodayCount: options?.reviewedTodayCount ?? 3,
    cards: options?.cards ?? [CARD_1, CARD_2],
    conflictOnce: options?.gradeStatus === 409,
  };

  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace("/bff/api/", "");

    if (path === "review/due" && req.method() === "GET") {
      state.dueCalls.push(url.search);
      return route.fulfill({
        json: {
          dueCount: state.dueCount,
          newCount: state.newCount,
          newRemainingToday: state.newRemainingToday,
          incompleteErrorLogCount: state.incompleteErrorLogCount,
          reviewedTodayCount: state.reviewedTodayCount,
          cards: state.cards,
        },
      });
    }

    if (path === "review/grade" && req.method() === "POST") {
      const body = req.postDataJSON() as (typeof state.grades)[number];
      state.grades.push(body);
      state.gradeQueries.push(url.search);

      if (state.conflictOnce) {
        state.conflictOnce = false;
        return route.fulfill({
          status: 409,
          json: { title: "version_conflict", status: 409, code: "version_conflict" },
        });
      }

      state.dueCount = Math.max(0, state.dueCount - 1);
      state.reviewedTodayCount += 1;

      return route.fulfill({
        json: {
          card: {
            sourceType: body.sourceType,
            sourceId: body.sourceId,
            sourceKey: body.sourceKey,
            version: (body.version ?? 0) + 1,
            state: body.rating === 1 ? "learning" : "review",
            nextReviewAt: "2026-12-30T00:00:00Z",
            interval: body.rating === 1 ? { value: 10, unit: "minute" } : { value: 3, unit: "day" },
          },
          dueCount: state.dueCount,
          newCount: state.newCount,
          newRemainingToday: state.newRemainingToday,
          incompleteErrorLogCount: state.incompleteErrorLogCount,
          reviewedTodayCount: state.reviewedTodayCount,
        },
      });
    }

    if (path === "roadmaps") {
      return route.fulfill({ json: { items: [] } });
    }
    return route.fulfill({ json: { items: [], nextCursor: null } });
  });

  return state;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`ôn thẻ FSRS (${colorScheme}): chấm Quên chỉ gửi 1 lần và retry cục bộ, axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const state = await setupReviewMocks(page);

    await page.goto("/review");
    await expect(page.getByRole("heading", { name: CARD_1.title })).toBeVisible();
    await expect(page.getByText(/Bạn còn 2 lỗi chưa ghi nguyên nhân hoặc cách sửa nên chưa tạo thành thẻ ôn\./)).toBeVisible();
    await expect(page.getByRole("link", { name: "Bổ sung trong Nhật ký lỗi" })).toHaveAttribute("href", "/error-logs");

    // Mặt trước thẻ 1
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    // Lật thẻ 1
    await page.getByRole("button", { name: "Hiện đáp án" }).click();
    await expect(page.getByText(/Bạn chưa thêm/)).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    // Chấm 1 Quên -> gửi POST 1 lần và xếp retry cuối lượt
    await page.getByRole("button", { name: /1.*Quên.*10 phút/ }).click();
    await expect.poll(() => state.grades.length).toBe(1);
    expect(state.grades[0]).toMatchObject({ sourceType: "error_log", sourceId: "err-1", rating: 1 });
    // Máy chủ cần múi giờ để biết ngày học mới bắt đầu lúc nào (BR-71).
    expect(state.dueCalls[0]).toContain("tz=");
    expect(state.gradeQueries[0]).toContain("tz=");

    // Thẻ 2 -> lật và chấm 3 Nhớ
    await expect(page.getByRole("heading", { name: CARD_2.title })).toBeVisible();
    await page.getByRole("button", { name: "Hiện đáp án" }).click();
    await page.getByRole("button", { name: /3.*Nhớ.*5 ngày/ }).click();
    await expect.poll(() => state.grades.length).toBe(2);
    expect(state.grades[1]).toMatchObject({ sourceType: "ai_question", sourceId: "q-2", rating: 3 });

    // Thẻ 1 quay lại dưới dạng thử nhớ lại cục bộ (không gọi POST lần 3)
    await expect(page.getByRole("heading", { name: CARD_1.title })).toBeVisible();
    await expect(page.getByText("Thử nhớ lại trong lượt này (không đổi lịch ôn)")).toBeVisible();
    await page.getByRole("button", { name: "Hiện đáp án" }).click();
    await page.getByRole("button", { name: "Đã nhớ lại" }).click();

    // Tổng kết lượt ôn
    await expect(page.getByRole("heading", { name: "Xong lượt ôn này" })).toBeVisible();
    await expect(page.getByText("Bạn đã chấm 2 thẻ trong lượt này.")).toBeVisible();
    await expect(page.getByText("Có 1 câu thử nhớ lại ngay trong lượt.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Ôn thêm 5 câu" })).toBeVisible();
    expect(state.grades).toHaveLength(2);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("Ctrl+K tìm thấy Ôn tập thẻ và mở /review", async ({ page }) => {
  await setupReviewMocks(page, { cards: [CARD_2], incompleteErrorLogCount: 0 });
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: CARD_2.title })).toBeVisible();

  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Tìm nhanh trong LearnOps" });
  await expect(dialog).toBeVisible();
  const box = page.getByRole("combobox", { name: "Tìm bài học, trò chơi" });
  await box.fill("on tap the");
  const option = page.getByRole("option", { name: "Ôn tập thẻ" });
  await expect(option).toBeVisible();
  await box.press("Enter");
  await expect(page).toHaveURL(/\/review$/);
  await expect(dialog).toHaveCount(0);
});

test("xung đột phiên bản 409 báo nhẹ và tải lại hàng đợi", async ({ page }) => {
  const state = await setupReviewMocks(page, {
    cards: [CARD_1],
    incompleteErrorLogCount: 0,
    gradeStatus: 409,
    gradeCode: "version_conflict",
  });
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: CARD_1.title })).toBeVisible();
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await page.getByRole("button", { name: /3.*Nhớ/ }).click();
  await expect(page.getByText("Thẻ này vừa được cập nhật ở nơi khác. Danh sách thẻ đã được tải lại.")).toBeVisible();
  await expect.poll(() => state.dueCalls.length).toBeGreaterThanOrEqual(2);
});

test("chuyển sang chip Lỗi đã ghi từ /review?noteId=... tự xóa noteId", async ({ page }) => {
  const state = await setupReviewMocks(page, { cards: [CARD_2], incompleteErrorLogCount: 0 });
  await page.goto("/review?noteId=note-123");
  await expect(page.getByRole("heading", { name: CARD_2.title })).toBeVisible();
  expect(state.dueCalls[0]).toContain("noteId=note-123");

  await page.getByRole("button", { name: "Lỗi đã ghi" }).click();
  await expect(page).toHaveURL(/\/review\?sourceType=error_log$/);
  await expect.poll(() => state.dueCalls.some((q) => q.includes("sourceType=error_log") && !q.includes("noteId="))).toBe(true);
});

const DASHBOARD_OVERVIEW = {
  errorLogsLast7Days: 2,
  roadmaps: [
    {
      id: "r1",
      title: "Fullstack .NET",
      status: "studying",
      nextStep: { type: "item", id: "i1", title: "Quan hệ một-nhiều", weekPosition: 1 },
      percent: 50,
      doneCount: 1,
      totalCount: 2,
      currentWeek: {
        id: "w1",
        position: 1,
        name: "EF Core",
        items: [
          { id: "i1", title: "Quan hệ một-nhiều", status: "in_progress", version: 1, noteCount: 0, errorLogCount: 0 },
          { id: "i2", title: "Truy vấn N+1", status: "done", version: 1, noteCount: 0, errorLogCount: 0 },
        ],
      },
      weeks: [{ id: "w1", position: 1, name: "EF Core", state: "current", percent: 50, doneCount: 1, totalCount: 2 }],
    },
  ],
};

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
}

async function setupDashboardReviewMocks(
  page: Page,
  onReviewDue: (fulfill: (init: { status?: number; json: object }) => Promise<void>) => Promise<void> | void,
) {
  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư" } }));
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: DASHBOARD_OVERVIEW }));
  await page.route("**/bff/api/roadmaps", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/bff/api/review/due*", async (route) => {
    await onReviewDue((init) => route.fulfill(init));
  });
}

test("Tổng quan có thẻ cần ôn: không giữ trang lại, không nhảy bố cục khi API trả chậm, menu Luyện tập hiện số thẻ rồi dẫn tới /review", async ({ page }) => {
  let releaseDue = () => {};
  const dueReady = new Promise<void>((resolve) => {
    releaseDue = resolve;
  });

  await setupDashboardReviewMocks(page, async (fulfill) => {
    await dueReady;
    await fulfill({
      json: {
        dueCount: 4,
        newCount: 6,
        newRemainingToday: 9,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 1,
        cards: [CARD_1],
      },
    });
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chào Minh Thư");
  const roadmapHeading = page.getByRole("heading", { name: "Fullstack .NET" });
  await expect(roadmapHeading).toBeVisible();
  await expect(page.locator('main a[href="/review"]')).toHaveCount(0);

  const yBefore = (await roadmapHeading.boundingBox())!.y;

  releaseDue();
  const practiceLink = page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: /Luyện tập/ });
  await expect(practiceLink).toContainText("4");

  const yAfter = (await roadmapHeading.boundingBox())!.y;
  expect(Math.abs(yAfter - yBefore)).toBeLessThanOrEqual(1);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  await practiceLink.click();
  await expect(page.getByRole("heading", { name: "4 thẻ đang chờ bạn ôn" })).toBeVisible();
  await page.getByRole("link", { name: "Ôn 5 câu" }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole("heading", { name: CARD_1.title })).toBeVisible();
});

test("Tổng quan khi dueCount bằng 0: không hiện lối vào ôn thẻ", async ({ page }) => {
  let called = false;
  await setupDashboardReviewMocks(page, async (fulfill) => {
    called = true;
    await fulfill({
      json: {
        dueCount: 0,
        newCount: 0,
        newRemainingToday: 10,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 0,
        cards: [],
      },
    });
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await expect.poll(() => called).toBe(true);
  await page.waitForLoadState("networkidle");
  await expect(page.locator('main a[href="/review"]')).toHaveCount(0);
  await expect(page.getByText(/thẻ cần ôn/)).toHaveCount(0);
});

test("Tổng quan khi API ôn thẻ lỗi 503: vẫn hiện bình thường, không báo lỗi và không hiện lối vào", async ({ page }) => {
  let called = false;
  await setupDashboardReviewMocks(page, async (fulfill) => {
    called = true;
    await fulfill({
      status: 503,
      json: { title: "api_unavailable", status: 503, code: "api_unavailable" },
    });
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await expect.poll(() => called).toBe(true);
  await page.waitForLoadState("networkidle");
  await expect(page.locator('main a[href="/review"]')).toHaveCount(0);
  // Next.js tự chèn route announcer rỗng có role="alert" ngoài .in-app nên chỉ kiểm trong khung ứng dụng.
  await expect(page.locator(".in-app").getByRole("alert")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("gõ câu trả lời: Enter lật thẻ, so được với đáp án, không gửi lên máy chủ, sang thẻ mới thì ô trống", async ({ page }) => {
  const state = await setupReviewMocks(page);
  await page.goto("/review");
  const box = page.getByRole("textbox", { name: "Câu trả lời của bạn" });

  // Phím cách và phím số là chữ khi đang gõ, không phải phím tắt.
  await box.pressSequentially("thiếu include 1");
  await expect(box).toHaveValue("thiếu include 1");
  await expect(page.getByRole("heading", { name: "Bạn nhớ câu này tới đâu?" })).toHaveCount(0);

  // Đang ghép chữ (bộ gõ Việt, Trung, Nhật) thì Enter là chọn chữ, không lật thẻ.
  await box.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(box).toBeVisible();

  await box.press("Enter");
  await expect(page.getByText("thiếu include 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bạn nhớ câu này tới đâu?" })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.keyboard.press("3");
  await expect(page.getByRole("heading", { name: CARD_2.title })).toBeVisible();
  await expect(box).toHaveValue("");
  expect(JSON.stringify(state.grades)).not.toContain("thiếu include");

  // Không gõ gì vẫn xem được đáp án, và không hiện khung trả lời trống.
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByText("Câu trả lời của bạn", { exact: true })).toHaveCount(0);
});

test("màn hình 360px: thấy ngay thẻ đầu tiên không cần cuộn, số liệu và dải nhắc nằm dưới thẻ, không đè chữ", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await setupReviewMocks(page);

  await page.goto("/review");
  await expect(page.getByRole("heading", { name: CARD_1.title })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const cardBox = (await page.locator("article").boundingBox())!;
  const titleBox = (await page.locator("#review-card-title").boundingBox())!;
  const revealBox = (await page.getByRole("button", { name: "Hiện đáp án" }).boundingBox())!;
  const navBox = (await page.locator("header.app-header nav").boundingBox())!;
  const stats = page.locator('section[aria-label="Thống kê ôn tập"]');
  const statsBox = (await stats.boundingBox())!;
  const bannerBox = (await page.locator("aside").boundingBox())!;

  expect(cardBox.y).toBeGreaterThanOrEqual(0);
  expect(titleBox.y).toBeGreaterThanOrEqual(0);
  expect(revealBox.y + revealBox.height).toBeLessThanOrEqual(navBox.y);
  expect(statsBox.y).toBeGreaterThanOrEqual(cardBox.y + cardBox.height - 1);
  expect(bannerBox.y).toBeGreaterThanOrEqual(statsBox.y + statsBox.height - 1);

  const statBoxes = await stats.locator(":scope > div").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  expect(statBoxes).toHaveLength(3);
  for (let i = 0; i < statBoxes.length; i++) {
    for (let j = i + 1; j < statBoxes.length; j++) {
      expect(boxesOverlap(statBoxes[i]!, statBoxes[j]!)).toBe(false);
    }
  }

  const chipBoxes = await page.locator('[role="group"][aria-label="Lọc theo nguồn thẻ"] button').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  expect(chipBoxes.length).toBeGreaterThanOrEqual(5);
  for (let i = 0; i < chipBoxes.length; i++) {
    for (let j = i + 1; j < chipBoxes.length; j++) {
      expect(boxesOverlap(chipBoxes[i]!, chipBoxes[j]!)).toBe(false);
    }
  }

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("lưu kết quả lỗi thì nút chấm đứng yên, bấm lại đúng chỗ cũ vẫn là Nhớ", async ({ page }) => {
  await setupReviewMocks(page, { cards: [CARD_1] });
  const ratings: number[] = [];
  await page.route("**/bff/api/review/grade*", (route) => {
    ratings.push((route.request().postDataJSON() as { rating: number }).rating);
    return route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      json: { title: "api_unavailable", status: 503, code: "api_unavailable" },
    });
  });
  await page.goto("/review");
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  const good = page.getByRole("button", { name: /Nhớ/ });
  await good.scrollIntoViewIfNeeded();
  await good.click();
  const before = (await good.boundingBox())!;
  await expect(page.getByText("Chưa lưu được kết quả")).toBeVisible();
  const after = (await good.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
  await expect.poll(() => ratings).toEqual([3, 3]);
});

for (const [width, height] of [[1280, 800], [360, 780]] as const) {
  test(`${width}px: ô trả lời và nút Hiện đáp án nằm trong màn đầu`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setupReviewMocks(page, { cards: [CARD_1] });
    await page.goto("/review");
    await expect(page.getByLabel("Câu trả lời của bạn")).toBeInViewport({ ratio: 1 });
    const reveal = (await page.getByRole("button", { name: "Hiện đáp án" }).boundingBox())!;
    const menu = await page.getByRole("navigation").last().boundingBox();
    const bottom = width < 600 && menu ? menu.y : height;
    expect(reveal.y + reveal.height).toBeLessThanOrEqual(bottom);
  });
}
