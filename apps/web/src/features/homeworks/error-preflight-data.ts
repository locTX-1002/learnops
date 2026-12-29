import type { ErrorLogSummary } from "@/features/error-logs/error-log-data";
import type { HomeworkCriterion } from "./homework-data";

export const MAX_PREFLIGHT_ITEMS = 5;
export const MAX_PREFLIGHT_ERRORS = 3;
export const PREFLIGHT_STORAGE_PREFIX = "learnops.hwPreflight.v1:";

/** Lấy tối đa 5 mã mục học không trùng nhau từ các tiêu chí bài tập. */
export function collectCriterionItemIds(criteria: readonly HomeworkCriterion[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const criterion of criteria) {
    const id = criterion.itemId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_PREFLIGHT_ITEMS) break;
  }
  return result;
}

/** Gộp danh sách lỗi từ nhiều mục học: bỏ trùng, mới nhất trước, cắt tối đa 3 lỗi. */
export function mergePreflightErrors(
  pages: readonly (readonly ErrorLogSummary[])[],
  limit: number = MAX_PREFLIGHT_ERRORS,
): ErrorLogSummary[] {
  const byId = new Map<string, ErrorLogSummary>();
  for (const page of pages) {
    for (const err of page) {
      if (!err?.id || byId.has(err.id)) continue;
      byId.set(err.id, err);
    }
  }
  return [...byId.values()]
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, Math.max(0, limit));
}

export function parseCheckedPreflight(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string" || !entry || seen.has(entry)) continue;
      seen.add(entry);
      ids.push(entry);
    }
    return ids;
  } catch {
    return [];
  }
}

export function toggleCheckedPreflight(ids: readonly string[], errorId: string): string[] {
  return ids.includes(errorId) ? ids.filter((id) => id !== errorId) : [...ids, errorId];
}

export function readCheckedPreflight(homeworkId: string): string[] {
  try {
    return parseCheckedPreflight(localStorage.getItem(PREFLIGHT_STORAGE_PREFIX + homeworkId));
  } catch {
    return [];
  }
}

export function writeCheckedPreflight(homeworkId: string, ids: readonly string[]): void {
  try {
    localStorage.setItem(PREFLIGHT_STORAGE_PREFIX + homeworkId, JSON.stringify(ids));
  } catch {
    // Trình duyệt ẩn danh hoặc đầy bộ nhớ: bỏ qua không làm hỏng trang bài tập.
  }
}
