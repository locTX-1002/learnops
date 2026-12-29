import type { Locale } from "@/i18n";

export const STUDY_TEXTS = {
  vi: {
    heatmapTitle: "12 tuần học vừa qua",
    streakLabel: "Học liên tiếp",
    longestLabel: "Dài nhất từng đạt",
    activeDaysLabel: "Số ngày có học",
    recentLabel: "7 ngày qua",
    daysUnit: "ngày",
    actionsUnit: "việc đã làm",
    less: "Ít",
    more: "Nhiều",
    timerTitle: "Đồng hồ tập trung",
    focusGroupLabel: "Thời lượng tập trung",
    breakGroupLabel: "Thời lượng nghỉ",
    modeFocus15: "15p",
    modeFocus: "25p",
    modeFocus45: "45p",
    modeShort: "Nghỉ 5p",
    modeLong: "Nghỉ 15p",
    modeFocusLabel: "Tập trung 25 phút",
    modeShortLabel: "Nghỉ ngắn 5 phút",
    modeLongLabel: "Nghỉ dài 15 phút",
    start: "Bắt đầu",
    pause: "Tạm dừng",
    reset: "Đặt lại",
    soundOff: "Âm báo: Tắt",
    soundOn: "Âm báo: Bật",
    sessionsToday: "Hôm nay",
    sessionsUnit: "phiên",
    done: "Hết giờ rồi, bạn nghỉ một chút nhé.",
    doneBreak: "Hết giờ nghỉ rồi, quay lại học tiếp nhé.",
    exportMarkdown: "Tải lộ trình về",
    progressLine: "Tiến độ",
    homeworkPending: "Bài tập: chưa nộp",
    homeworkDone: "Bài tập: đã nộp",
    weekLabel: "Tuần",
  },
  en: {
    heatmapTitle: "12-week study rhythm",
    streakLabel: "Current streak",
    longestLabel: "Longest streak",
    activeDaysLabel: "Active days",
    recentLabel: "Last 7 days",
    daysUnit: "days",
    actionsUnit: "actions",
    less: "Less",
    more: "More",
    timerTitle: "Focus timer",
    focusGroupLabel: "Focus duration",
    breakGroupLabel: "Break duration",
    modeFocus15: "15m",
    modeFocus: "25m",
    modeFocus45: "45m",
    modeShort: "5m break",
    modeLong: "15m break",
    modeFocusLabel: "Focus 25 minutes",
    modeShortLabel: "Short break 5 minutes",
    modeLongLabel: "Long break 15 minutes",
    start: "Start",
    pause: "Pause",
    reset: "Reset",
    soundOff: "Chime: Off",
    soundOn: "Chime: On",
    sessionsToday: "Today",
    sessionsUnit: "sessions",
    done: "Time is up, take a short breather.",
    doneBreak: "Break is over, ready to continue.",
    exportMarkdown: "Export Markdown",
    progressLine: "Progress",
    homeworkPending: "Homework: pending",
    homeworkDone: "Homework: submitted",
    weekLabel: "Week",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type StudyTextKey = keyof typeof STUDY_TEXTS.vi;

export function studyText(locale: Locale, key: StudyTextKey): string {
  return STUDY_TEXTS[locale][key];
}

export function formatHeatmapSummary(
  locale: Locale,
  activity: { currentStreakDays: number; activeDaysLast84Days: number; actionsLast7Days: number },
): string {
  if (locale === "en") {
    return `Current streak ${activity.currentStreakDays} days, ${activity.activeDaysLast84Days} active days in the last 12 weeks, ${activity.actionsLast7Days} actions in the last 7 days.`;
  }
  return `Chuỗi hiện tại ${activity.currentStreakDays} ngày, ${activity.activeDaysLast84Days} ngày có học trong 12 tuần qua, ${activity.actionsLast7Days} thao tác trong 7 ngày qua.`;
}
