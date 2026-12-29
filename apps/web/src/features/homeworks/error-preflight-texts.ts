import type { Locale } from "@/i18n";

export const PREFLIGHT_TEXTS = {
  vi: {
    regionLabel: "Nhắc lỗi cũ trước khi làm bài",
    summaryPrefix: "Lỗi cũ cần tránh trước khi làm bài",
    intro: "Những lỗi bạn từng gặp ở các bài liên quan trong tuần này. Tích vào từng lỗi khi đã nhớ tránh.",
    checkedPrefix: "Đã soát",
    viewFix: "Xem cách sửa",
    fromLesson: "Bài",
    allChecked: "Bạn đã soát hết các lỗi cũ của tuần này.",
  },
  en: {
    regionLabel: "Past mistakes checklist",
    summaryPrefix: "Past mistakes to avoid",
    intro: "Errors you met in related lessons this week. Check each one once you remember to avoid it.",
    checkedPrefix: "Checked",
    viewFix: "View fix",
    fromLesson: "Lesson",
    allChecked: "You have checked all past mistakes for this week.",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type PreflightTextKey = keyof typeof PREFLIGHT_TEXTS.vi;

export function preflightText(locale: Locale, key: PreflightTextKey): string {
  return PREFLIGHT_TEXTS[locale][key];
}
