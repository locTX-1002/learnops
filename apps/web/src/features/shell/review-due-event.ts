export const REVIEW_DUE_EVENT = "learnops:review-due";

export function emitReviewDueCount(dueCount: number): void {
  if (typeof window === "undefined") return;
  if (!Number.isFinite(dueCount) || dueCount < 0) return;
  window.dispatchEvent(new CustomEvent<number>(REVIEW_DUE_EVENT, { detail: dueCount }));
}
