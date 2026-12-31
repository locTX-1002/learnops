import type { Locale } from "@/i18n";
import { searchText } from "./search-texts";

export type SearchGroup = "actions" | "commands" | "roadmaps" | "notes" | "errors";

export type SearchCommand = "toggle-theme" | "toggle-locale";

export interface SearchHit {
  id: string;
  group: SearchGroup;
  title: string;
  subtitle?: string;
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
    { id: "act-import-pdf", group: "actions", title: searchText(locale, "actImportPdf"), href: "/roadmaps/import-pdf" },
    { id: "act-load-balancer", group: "actions", title: searchText(locale, "actLoadBalancer"), href: "/practice/load-balancer" },
    { id: "act-bug-hunt", group: "actions", title: searchText(locale, "actBugHunt"), href: "/practice/bug-hunt" },
    { id: "act-speaking", group: "actions", title: searchText(locale, "actSpeaking"), href: "/practice/speaking" },
    { id: "act-writing", group: "actions", title: searchText(locale, "actWriting"), href: "/practice/writing" },
    { id: "act-typing", group: "actions", title: searchText(locale, "actTyping"), href: "/practice/typing" },
    { id: "act-games", group: "actions", title: searchText(locale, "actGames"), href: "/practice/games" },
    { id: "act-trash", group: "actions", title: searchText(locale, "actTrash"), href: "/trash" },
    { id: "act-profile", group: "actions", title: searchText(locale, "actProfile"), href: "/profile" },
    { id: "act-settings", group: "actions", title: searchText(locale, "actSettings"), href: "/settings" },
    {
      id: "act-http-microscope",
      group: "actions",
      title: searchText(locale, "actHttpMicroscope"),
      href: "/practice/http-microscope",
    },
  ];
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
    const haystack = normalizeSearchText(`${hit.title} ${hit.subtitle ?? ""}`);
    return terms.every((term) => haystack.includes(term));
  });
}
