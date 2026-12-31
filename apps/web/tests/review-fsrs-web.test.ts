import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cardKey,
  enqueueLocalRetry,
  formatReviewInterval,
  isReviewSourceType,
  type ReviewCard,
  type SessionCard,
} from "@/features/review/review-data";
import { REVIEW_TEXTS } from "@/features/review/review-texts";
import { buildQuickActions } from "@/features/search/search-data";
import { SEARCH_TEXTS } from "@/features/search/search-texts";

const SAMPLE_CARD: ReviewCard = {
  sourceType: "error_log",
  sourceId: "e1",
  sourceKey: "",
  version: null,
  state: "new",
  title: "Quên await khi gọi EF Core",
  prompt: "Vì sao query trả về `Task<List<User>>`?",
  answer: "Cần thêm `await` trước `ToListAsync()`.",
  contextTitle: "Async/Await",
  nextReviewAt: null,
  previewIntervals: {
    again: { value: 10, unit: "minute" },
    hard: { value: 1, unit: "day" },
    good: { value: 3, unit: "day" },
    easy: { value: 7, unit: "day" },
  },
};

const SECOND_CARD: ReviewCard = {
  ...SAMPLE_CARD,
  sourceType: "ai_question",
  sourceId: "q1",
  title: "Khóa ngoại là gì?",
};

describe("review-data helpers", () => {
  it("định dạng khoảng ôn phút, giờ và ngày đúng song ngữ vi/en", () => {
    expect(formatReviewInterval({ value: 10, unit: "minute" }, "vi")).toBe("10 phút");
    expect(formatReviewInterval({ value: 10, unit: "minute" }, "en")).toBe("10m");
    expect(formatReviewInterval({ value: 15, unit: "minute" }, "vi")).toBe("15 phút");
    expect(formatReviewInterval({ value: 15, unit: "minute" }, "en")).toBe("15m");
    expect(formatReviewInterval({ value: 580, unit: "minute" }, "vi")).toBe("~10 giờ");
    expect(formatReviewInterval({ value: 580, unit: "minute" }, "en")).toBe("~10h");
    expect(formatReviewInterval({ value: 60, unit: "minute" }, "vi")).toBe("~1 giờ");
    expect(formatReviewInterval({ value: 60, unit: "minute" }, "en")).toBe("~1h");
    expect(formatReviewInterval({ value: 3, unit: "day" }, "vi")).toBe("3 ngày");
    expect(formatReviewInterval({ value: 3, unit: "day" }, "en")).toBe("3d");
  });

  it("nhận diện đúng sourceType và tạo cardKey duy nhất", () => {
    expect(isReviewSourceType("error_log")).toBe(true);
    expect(isReviewSourceType("ai_question")).toBe(true);
    expect(isReviewSourceType("play_mistake")).toBe(true);
    expect(isReviewSourceType("lesson_check")).toBe(true);
    expect(isReviewSourceType("invalid")).toBe(false);
    expect(isReviewSourceType(null)).toBe(false);
    expect(cardKey(SAMPLE_CARD)).toBe("error_log:e1:");
  });

  it("enqueueLocalRetry chỉ thêm 1 lần cho mỗi thẻ và không lặp lại trên bản retry", () => {
    const initial: SessionCard[] = [
      { card: SAMPLE_CARD, localRetry: false },
      { card: SECOND_CARD, localRetry: false },
    ];

    const afterAgain = enqueueLocalRetry(initial, 0, SAMPLE_CARD);
    expect(afterAgain).toHaveLength(3);
    expect(afterAgain[2]).toEqual({ card: SAMPLE_CARD, localRetry: true });
    // Không làm thay đổi mảng gốc.
    expect(initial).toHaveLength(2);

    // Gọi lại khi đã có bản retry trong hàng đợi thì giữ nguyên.
    const duplicate = enqueueLocalRetry(afterAgain, 0, SAMPLE_CARD);
    expect(duplicate).toHaveLength(3);

    // Đang ở chính bản retry thì không bao giờ chèn thêm.
    const fromRetry = enqueueLocalRetry(afterAgain, 2, SAMPLE_CARD);
    expect(fromRetry).toHaveLength(3);
  });

  it("thêm mục Ôn tập thẻ vào thao tác tìm nhanh Ctrl+K", () => {
    expect(buildQuickActions("vi").find((hit) => hit.href === "/review")?.title).toBe("Ôn tập thẻ");
    expect(buildQuickActions("en").find((hit) => hit.href === "/review")?.title).toBe("Review flashcards");
  });
});

describe("review texts and hygiene", () => {
  it("đủ khóa song ngữ vi/en, không gạch dài, không từ cấm", () => {
    for (const dict of [REVIEW_TEXTS, SEARCH_TEXTS]) {
      expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
      for (const locale of ["vi", "en"] as const) {
        for (const [key, value] of Object.entries(dict[locale])) {
          expect(value, `${locale}.${key}`).not.toBe("");
          expect(value, `${locale}.${key}`).not.toMatch(/[–—]/);
          expect(value, `${locale}.${key}`).not.toMatch(/SM-2|AI Quiz|10 hành động/i);
        }
      }
    }
    for (const [key, value] of Object.entries(REVIEW_TEXTS.vi)) {
      expect(value, `vi.${key}`).not.toMatch(/hàng đợi/i);
    }
  });

  it("không dùng inline style= trong mã giao diện review", () => {
    const reviewDir = path.resolve(import.meta.dirname, "../src/features/review");
    const pageSource = readFileSync(path.join(reviewDir, "review-page.tsx"), "utf8");
    const routeSource = readFileSync(path.resolve(import.meta.dirname, "../src/app/(app)/review/page.tsx"), "utf8");
    expect(pageSource).not.toMatch(/\bstyle\s*=/);
    expect(routeSource).not.toMatch(/\bstyle\s*=/);
  });
});
