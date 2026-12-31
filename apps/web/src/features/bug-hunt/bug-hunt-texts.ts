import type { Locale } from "@/i18n";

export const BUG_HUNT_TEXTS = {
  vi: {
    caseLabel: "Câu",
    timerOff: "Bật đồng hồ",
    timerOn: "Tắt đồng hồ",
    timerWaits: "Đồng hồ chỉ chạy khi bạn chọn dòng đầu tiên.",
    timeUp: "Hết 2 phút rồi, bạn vẫn có thể chơi tiếp các câu còn lại.",
    pickLineHint: "Bước 1: Chạm vào dòng code chứa lỗi.",
    pickFixHint: "Bước 2: Chọn cách sửa đúng nhất.",
    linePrefix: "Dòng",
    feedbackGood: "Đúng",
    feedbackWarn: "Chưa đúng",
    takeawayLabel: "Ghi nhớ nhanh",
    nextCase: "Câu tiếp theo",
    seeSummary: "Xem kết quả",
    doneTitle: "Hoàn thành lượt săn lỗi",
    cleanSummaryPrefix: "Tìm trúng ngay lần đầu",
    cleanCase: "Đúng ngay lần đầu",
    retryUnit: "lần thử lại",
    playAgain: "Chơi lại",
    logError: "Ghi vào Nhật ký lỗi",
  },
  en: {
    caseLabel: "Case",
    timerOff: "Enable timer",
    timerOn: "Disable timer",
    timerWaits: "The clock starts with your first pick.",
    timeUp: "Time is up, you can still finish the remaining cases.",
    pickLineHint: "Step 1: Tap the line containing the bug.",
    pickFixHint: "Step 2: Choose the best fix.",
    linePrefix: "Line",
    feedbackGood: "Correct",
    feedbackWarn: "Incorrect",
    takeawayLabel: "Quick takeaway",
    nextCase: "Next case",
    seeSummary: "See summary",
    doneTitle: "Bug hunt complete",
    cleanSummaryPrefix: "Solved on first try",
    cleanCase: "Right first time",
    retryUnit: "retries",
    playAgain: "Play again",
    logError: "Save to Error logs",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type BugHuntTextKey = keyof typeof BUG_HUNT_TEXTS.vi;

export function bugHuntText(locale: Locale, key: BugHuntTextKey): string {
  return BUG_HUNT_TEXTS[locale][key];
}
