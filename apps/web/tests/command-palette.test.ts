import { describe, expect, it } from "vitest";
import { slugifyHeading } from "@/features/items/lesson-toc";
import { buildPreferenceCommands, buildQuickActions, filterHits } from "@/features/search/search-data";
import { SEARCH_TEXTS } from "@/features/search/search-texts";
import { pickAvatarInitial } from "@/features/shell/user-avatar-event";

describe("command palette destinations and preference commands", () => {
  it("indexes all core LearnOps destinations including Import PDF", () => {
    const hrefs = new Set(buildQuickActions("vi").map((item) => item.href));
    for (const route of [
      "/dashboard",
      "/roadmaps",
      "/roadmaps/import-pdf",
      "/review",
      "/notes",
      "/error-logs",
      "/profile",
      "/settings",
      "/trash",
      "/practice/bug-hunt",
      "/practice/speaking",
      "/practice/writing",
      "/practice/typing",
      "/practice/games",
      "/practice/http-microscope",
      "/practice/load-balancer",
    ]) {
      expect(hrefs.has(route), route).toBe(true);
    }
  });

  it("matches Import PDF query in Vietnamese and English without breaking roadmap search", () => {
    expect(filterHits(buildQuickActions("vi"), "pdf").map((hit) => hit.href)).toEqual(["/roadmaps/import-pdf"]);
    expect(filterHits(buildQuickActions("en"), "import pdf").map((hit) => hit.href)).toEqual(["/roadmaps/import-pdf"]);
    expect(filterHits(buildQuickActions("vi"), "lo trinh").map((hit) => hit.href)).toEqual(["/roadmaps"]);
    expect(filterHits(buildQuickActions("vi"), "luyen noi").map((hit) => hit.href)).toEqual(["/practice/speaking"]);
    expect(filterHits(buildQuickActions("en"), "shadowing").map((hit) => hit.href)).toEqual(["/practice/speaking"]);
    expect(filterHits(buildQuickActions("vi"), "luyen go").map((hit) => hit.href)).toEqual(["/practice/typing"]);
    expect(filterHits(buildQuickActions("en"), "pinyin").map((hit) => hit.href)).toEqual(["/practice/typing"]);
    expect(filterHits(buildQuickActions("en"), "arcade").map((hit) => hit.href)).toEqual(["/practice/games"]);
  });

  it("builds theme and language commands matching current preferences", () => {
    const viLight = buildPreferenceCommands("vi", false);
    expect(viLight.map((item) => item.command)).toEqual(["toggle-theme", "toggle-locale"]);
    expect(viLight[0]!.title).toBe(SEARCH_TEXTS.vi.cmdThemeDark);
    expect(viLight[1]!.title).toBe(SEARCH_TEXTS.vi.cmdLangEn);

    const enDark = buildPreferenceCommands("en", true);
    expect(enDark[0]!.title).toBe(SEARCH_TEXTS.en.cmdThemeLight);
    expect(enDark[1]!.title).toBe(SEARCH_TEXTS.en.cmdLangVi);

    expect(filterHits(viLight, "nen toi").map((hit) => hit.command)).toEqual(["toggle-theme"]);
    expect(filterHits(enDark, "vietnamese").map((hit) => hit.command)).toEqual(["toggle-locale"]);
  });
});

describe("header avatar initial and sticky lesson TOC slugs", () => {
  it("picks uppercase first grapheme safely for Vietnamese and empty inputs", () => {
    expect(pickAvatarInitial("Minh Thư", "vi")).toBe("M");
    expect(pickAvatarInitial("  đức anh", "vi")).toBe("Đ");
    expect(pickAvatarInitial("", "vi")).toBeNull();
    expect(pickAvatarInitial("   ", "en")).toBeNull();
    expect(pickAvatarInitial(null, "en")).toBeNull();
  });

  it("slugifies Vietnamese markdown headings stably", () => {
    expect(slugifyHeading("Cách viết tiêu chí chấp nhận")).toBe("cach-viet-tieu-chi-chap-nhan");
    expect(slugifyHeading("Đường sắt & HTTP/2")).toBe("duong-sat-http-2");
    expect(slugifyHeading("!!!")).toBe("section");
  });
});
