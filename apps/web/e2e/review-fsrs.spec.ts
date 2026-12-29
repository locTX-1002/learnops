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
    again: { value: 580, unit: "minute" as const },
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
    again: { value: 580, unit: "minute" as const },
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
            interval: body.rating === 1 ? { value: 580, unit: "minute" } : { value: 3, unit: "day" },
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
    await expect(page.getByText(/Còn 2 lỗi chưa có nguyên nhân hoặc cách sửa/)).toBeVisible();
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
    await page.getByRole("button", { name: /1.*Quên.*~10 giờ/ }).click();
    await expect.poll(() => state.grades.length).toBe(1);
    expect(state.grades[0]).toMatchObject({ sourceType: "error_log", sourceId: "err-1", rating: 1 });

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
  const box = page.getByRole("combobox", { name: "Tìm lộ trình, ghi chú" });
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
  await expect(page.getByText("Thẻ này vừa được cập nhật ở nơi khác. Hàng đợi đã được tải lại.")).toBeVisible();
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
