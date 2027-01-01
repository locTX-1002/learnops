import { PRACTICES, type PracticeId, type Subject } from "@/features/practice/practice-data";
import { practiceHint, practiceName, practiceText } from "@/features/practice/practice-texts";
import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import type { Locale } from "@/i18n";
import { searchText } from "./search-texts";

export type SearchGroup = "actions" | "commands" | "roadmaps" | "lessons" | "practice" | "notes" | "errors";

export type SearchCommand = "toggle-theme" | "toggle-locale";

export interface SearchHit {
  id: string;
  group: SearchGroup;
  title: string;
  subtitle?: string;
  /** Tên gọi khác mà người học có thể gõ, không hiện ra màn hình. */
  keywords?: string;
  href: string;
  command?: SearchCommand;
}

/** Chuẩn hóa tiếng Việt không dấu để gõ "lo trinh" vẫn khớp "Lộ trình". */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function buildQuickActions(locale: Locale): SearchHit[] {
  return [
    { id: "act-dashboard", group: "actions", title: searchText(locale, "actDashboard"), href: "/dashboard" },
    { id: "act-roadmaps", group: "actions", title: searchText(locale, "actRoadmaps"), href: "/roadmaps" },
    { id: "act-review", group: "actions", title: searchText(locale, "actReview"), href: "/review" },
    { id: "act-notes", group: "actions", title: searchText(locale, "actNotes"), href: "/notes" },
    { id: "act-errors", group: "actions", title: searchText(locale, "actErrorLogs"), href: "/error-logs" },
    { id: "act-new-error", group: "actions", title: searchText(locale, "actNewError"), href: "/error-logs/new" },
    { id: "act-games", group: "actions", title: searchText(locale, "actGames"), href: "/practice" },
    { id: "act-trash", group: "actions", title: searchText(locale, "actTrash"), href: "/trash" },
    { id: "act-profile", group: "actions", title: searchText(locale, "actProfile"), href: "/profile" },
    { id: "act-settings", group: "actions", title: searchText(locale, "actSettings"), href: "/settings" },
  ];
}

/** Từ người học hay gõ mà tên và câu giới thiệu của phần luyện không có. */
const PRACTICE_KEYWORDS: Partial<Record<PracticeId, string>> = {
  speaking: "shadowing nhại âm phát âm pronunciation",
  writing: "bảng tập viết chữ Hán Hanzi Kana",
  typing: "pinyin romaji nghe chép",
  "tone-track": "thanh điệu tone phát âm",
  "tone-sandhi": "thanh điệu tone phát âm",
  "stroke-race": "Hanzi Kana chữ Hán viết",
  "sentence-switchyard": "ngữ pháp grammar trật tự từ",
  "minimal-pairs": "phát âm pronunciation nghe",
  "shadowing-beat": "trọng âm phát âm shadowing rhythm",
  "kana-match": "hiragana katakana",
  "bug-hunt": "debug code",
  "sql-optimizer": "SQL index database optimizer",
  "git-conflict": "merge conflict",
  "erd-stations": "ERD SQL database foreign key",
  "http-microscope": "API request status",
  "load-balancer": "load balancer HTTP server",
  "ci-domino": "CI CD pipeline domino DevOps",
  "prompt-lab": "AI prompt injection bảo mật",
};

/** Lấy thẳng từ danh sách của trang Luyện tập, nên thêm trò mới là tìm thấy ngay. */
export function buildPracticeHits(locale: Locale): SearchHit[] {
  return PRACTICES.map(({ id, href, samples }) => ({
    id: `practice-${id}`,
    group: "practice",
    title: practiceName(locale, id),
    subtitle: (Object.keys(samples) as Subject[]).map((subject) => practiceText(locale, subject)).join(", "),
    keywords: `${practiceHint(locale, id)} ${PRACTICE_KEYWORDS[id] ?? ""} game trò chơi`,
    href,
  }));
}

export function buildLessonHits(roadmap: RoadmapDetail): SearchHit[] {
  return roadmap.weeks.flatMap((week) =>
    week.items.map((item) => ({ id: `lesson-${item.id}`, group: "lessons", title: item.title, subtitle: roadmap.title, href: `/items/${item.id}` }) as const),
  );
}

export function buildPreferenceCommands(locale: Locale, isDark: boolean): SearchHit[] {
  return [
    {
      id: "cmd-toggle-theme",
      group: "commands",
      title: searchText(locale, isDark ? "cmdThemeLight" : "cmdThemeDark"),
      subtitle: searchText(locale, "cmdThemeSub"),
      href: "",
      command: "toggle-theme",
    },
    {
      id: "cmd-toggle-locale",
      group: "commands",
      title: searchText(locale, locale === "vi" ? "cmdLangEn" : "cmdLangVi"),
      subtitle: searchText(locale, "cmdLangSub"),
      href: "",
      command: "toggle-locale",
    },
  ];
}

export function filterHits(hits: readonly SearchHit[], rawQuery: string): SearchHit[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) return [...hits];
  const terms = query.split(/\s+/).filter(Boolean);
  return hits.filter((hit) => {
    const haystack = normalizeSearchText(`${hit.title} ${hit.subtitle ?? ""} ${hit.keywords ?? ""}`);
    return terms.every((term) => haystack.includes(term));
  });
}
