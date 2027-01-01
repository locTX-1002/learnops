import type { Locale } from "@/i18n";

export type ReviewSourceType = "error_log" | "ai_question" | "play_mistake" | "lesson_check";
export type ReviewCardState = "new" | "learning" | "review" | "relearning";
export type ReviewRating = 1 | 2 | 3 | 4;

export interface ReviewInterval {
  value: number;
  unit: "minute" | "day";
}

export interface ReviewPreviewIntervals {
  again: ReviewInterval;
  hard: ReviewInterval;
  good: ReviewInterval;
  easy: ReviewInterval;
}

export interface ReviewCard {
  sourceType: ReviewSourceType;
  sourceId: string;
  sourceKey: string;
  version: number | null;
  state: ReviewCardState;
  title: string;
  prompt: string;
  answer: string;
  contextTitle: string | null;
  nextReviewAt: string | null;
  previewIntervals: ReviewPreviewIntervals;
}

/** Số thẻ của một khóa. */
export interface ReviewDeck {
  roadmapId: string;
  dueCount: number;
  newCount: number;
}

export interface ReviewDueResponse {
  dueCount: number;
  newCount: number;
  newRemainingToday: number;
  incompleteErrorLogCount: number;
  reviewedTodayCount: number;
  /** Bản API cũ chưa trả trường này, web có thể lên trước API vài phút. */
  decks?: ReviewDeck[];
  cards: ReviewCard[];
}

export interface ReviewGradeRequest {
  sourceType: ReviewSourceType;
  sourceId: string;
  sourceKey: string;
  rating: ReviewRating;
  version: number | null;
}

export interface ReviewGradeResponse {
  card: {
    sourceType: ReviewSourceType;
    sourceId: string;
    sourceKey: string;
    version: number;
    state: ReviewCardState;
    nextReviewAt: string;
    interval: ReviewInterval;
  };
  dueCount: number;
  newCount: number;
  newRemainingToday: number;
  incompleteErrorLogCount: number;
  reviewedTodayCount: number;
}

export interface SessionCard {
  card: ReviewCard;
  localRetry: boolean;
}

export const REVIEW_TURN_LIMIT = 5;

export const REVIEW_SOURCE_TYPES: readonly ReviewSourceType[] = [
  "error_log",
  "ai_question",
  "play_mistake",
  "lesson_check",
];

export function isReviewSourceType(value: string | null): value is ReviewSourceType {
  return value !== null && (REVIEW_SOURCE_TYPES as readonly string[]).includes(value);
}

export function cardKey(card: Pick<ReviewCard, "sourceType" | "sourceId" | "sourceKey">): string {
  return `${card.sourceType}:${card.sourceId}:${card.sourceKey}`;
}

export function formatReviewInterval(interval: ReviewInterval, locale: Locale): string {
  if (interval.unit === "minute") {
    if (interval.value < 60) {
      return locale === "en" ? `${interval.value}m` : `${interval.value} phút`;
    }
    const hours = Math.round(interval.value / 60);
    return locale === "en" ? `~${hours}h` : `~${hours} giờ`;
  }
  return locale === "en" ? `${interval.value}d` : `${interval.value} ngày`;
}

/**
 * Chèn đúng 1 bản thử nhớ lại cục bộ vào cuối lượt hiện tại khi người học bấm Quên.
 * Không chèn lặp nếu thẻ hiện tại đã là bản thử lại hoặc trong hàng đợi đã có sẵn bản thử lại của thẻ đó.
 */
export function enqueueLocalRetry(
  queue: readonly SessionCard[],
  currentIndex: number,
  card: ReviewCard,
): SessionCard[] {
  const current = queue[currentIndex];
  if (current?.localRetry) return [...queue];
  const key = cardKey(card);
  if (queue.some((item) => item.localRetry && cardKey(item.card) === key)) {
    return [...queue];
  }
  return [...queue, { card, localRetry: true }];
}
