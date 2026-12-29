import type { Locale } from "@/i18n";

export const SEARCH_TEXTS = {
  vi: {
    trigger: "Tìm nhanh",
    dialogLabel: "Tìm nhanh trong LearnOps",
    placeholder: "Tìm lộ trình, ghi chú, lỗi đã ghi...",
    groupActions: "Đi tới",
    groupRoadmaps: "Lộ trình",
    groupNotes: "Ghi chú",
    groupErrors: "Nhật ký lỗi",
    searching: "Đang tìm...",
    empty: "Không tìm thấy gì. Bạn thử từ khác nhé.",
    failed: "Chưa tải được hết kết quả. Kiểm tra mạng rồi thử lại.",
    retry: "Thử lại",
    hintMove: "↑ ↓ để chọn",
    hintOpen: "Enter để mở",
    hintClose: "Esc để đóng",
    close: "Đóng",
    untitledNote: "Ghi chú chưa đặt tên",
    actDashboard: "Tổng quan",
    actRoadmaps: "Khóa học và lộ trình của bạn",
    actNotes: "Ghi chú",
    actErrorLogs: "Nhật ký lỗi",
    actNewError: "Ghi lỗi mới",
    actBugHunt: "Tìm dòng lỗi trong 2 phút",
    actTrash: "Thùng rác",
    actSettings: "Cài đặt",
    actHttpMicroscope: "Kính hiển vi HTTP và Auth",
  },
  en: {
    trigger: "Quick search",
    dialogLabel: "Quick search across LearnOps",
    placeholder: "Search roadmaps, notes, error logs, or pages...",
    groupActions: "Quick navigation",
    groupRoadmaps: "Roadmaps",
    groupNotes: "Notes",
    groupErrors: "Error logs",
    searching: "Searching...",
    empty: "No matching results.",
    failed: "Some results could not be loaded. Check your connection and try again.",
    retry: "Try again",
    hintMove: "arrows to move",
    hintOpen: "Enter to open",
    hintClose: "Esc to close",
    close: "Close",
    untitledNote: "Untitled note",
    actDashboard: "Dashboard",
    actRoadmaps: "Courses and your roadmaps",
    actNotes: "Notes",
    actErrorLogs: "Error logs",
    actNewError: "New error log",
    actBugHunt: "2-minute bug hunt",
    actTrash: "Trash",
    actSettings: "Settings",
    actHttpMicroscope: "HTTP and Auth Microscope",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type SearchTextKey = keyof typeof SEARCH_TEXTS.vi;

export function searchText(locale: Locale, key: SearchTextKey): string {
  return SEARCH_TEXTS[locale][key];
}
