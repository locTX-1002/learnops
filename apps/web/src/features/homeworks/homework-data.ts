import { toResourceUrl } from "@/features/markdown/links";

/** Bản rút gọn đi kèm tuần ở trang lộ trình và Tổng quan. */
export interface WeekHomework {
  id: string;
  isSubmitted: boolean;
}

export interface HomeworkCriterion {
  id: string;
  title: string;
  isMet: boolean;
  /** Bài nên học lại khi chưa đạt. */
  itemId: string | null;
  itemTitle: string | null;
}

export interface HomeworkDetail {
  id: string;
  weekId: string;
  weekPosition: number;
  weekName: string | null;
  roadmapId: string;
  briefMd: string;
  hintStartMd: string | null;
  hintPitfallMd: string | null;
  sampleMd: string | null;
  submissionUrl: string | null;
  submittedAt: string | null;
  version: number;
  criteria: HomeworkCriterion[];
}

/** Nội dung gửi lên khi thêm hoặc sửa. Tiêu chí có id thì giữ dấu đã tích. */
export interface HomeworkDraft {
  briefMd: string;
  hintStartMd: string;
  hintPitfallMd: string;
  sampleMd: string;
  criteria: { id?: string; title: string; itemId: string | null }[];
}

export const MAX_TEXT = 10_000;
export const MAX_CRITERIA = 10;
export const MAX_CRITERION = 300;

export const HINTS = [
  ["hintStartMd", "homework.hintStart"],
  ["hintPitfallMd", "homework.hintPitfall"],
  ["sampleMd", "homework.sample"],
] as const;

export const isHomeworkDue = (week: { homework?: WeekHomework | null }) => week.homework?.isSubmitted === false;

/** Tuần đứng trước còn bài tập chưa nộp, tức tuần đang giữ tuần này đóng (BR-50). Null là tuần mở. */
export function blockingWeek<T extends { position: number; homework?: WeekHomework | null }>(
  weeks: T[],
  position: number,
): T | null {
  return weeks.find((week) => week.position < position && isHomeworkDue(week)) ?? null;
}

/** Link bài làm chỉ nhận https (BR-52). Dán thiếu phần đầu thì tự thêm. */
export function toSubmissionUrl(text: string): string | null {
  const url = toResourceUrl(text);
  return url && /^https:/i.test(url) ? url : null;
}

/**
 * Đồng bộ ô nhập link khi bản trên máy chủ thay đổi (ví dụ sửa ở tab khác rồi tải lại).
 * Nếu link trên máy chủ không đổi thì giữ nguyên chữ người dùng đang gõ dở.
 */
export function resolveSyncedLink(currentLink: string, previousSaved: string, nextSaved: string): string {
  return nextSaved === previousSaved ? currentLink : nextSaved;
}
