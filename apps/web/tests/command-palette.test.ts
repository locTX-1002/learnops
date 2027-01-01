import { describe, expect, it } from "vitest";
import { slugifyHeading } from "@/features/items/lesson-toc";
import { PRACTICES } from "@/features/practice/practice-data";
import { buildLessonHits, buildPracticeHits, buildPreferenceCommands, buildQuickActions, filterHits } from "@/features/search/search-data";
import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import { SEARCH_TEXTS } from "@/features/search/search-texts";
import { pickAvatarInitial } from "@/features/shell/user-avatar-event";

describe("command palette destinations and preference commands", () => {
  it("indexes all core LearnOps destinations", () => {
    const hrefs = new Set(buildQuickActions("vi").map((item) => item.href));
    for (const route of [
      "/dashboard",
      "/roadmaps",
      "/review",
      "/notes",
      "/error-logs",
      "/profile",
      "/settings",
      "/trash",
      "/practice",
    ]) {
      expect(hrefs.has(route), route).toBe(true);
    }
  });

  it("hides PDF import while no AI server exists and matches queries in both languages", () => {
    expect(filterHits(buildQuickActions("vi"), "pdf")).toEqual([]);
    expect(filterHits(buildQuickActions("en"), "import pdf")).toEqual([]);
    expect(filterHits(buildQuickActions("vi"), "lo trinh").map((hit) => hit.href)).toEqual(["/roadmaps"]);
    expect(filterHits(buildQuickActions("en"), "arcade").map((hit) => hit.href)).toEqual(["/practice"]);
  });

  it("finds every practice from the words learners actually type", () => {
    const find = (query: string, locale: "vi" | "en" = "vi") => filterHits(buildPracticeHits(locale), query).map((hit) => hit.href);
    expect(find("game")).toHaveLength(PRACTICES.length);
    expect(find("luyen noi")).toEqual(["/practice/speaking"]);
    expect(find("luyen go")).toEqual(["/practice/typing"]);
    expect(find("sql")).toEqual(["/practice/games/sql-optimizer", "/practice/games/erd-stations"]);
    expect(find("domino", "en")).toEqual(["/practice/games/ci-domino"]);
    expect(find("phat am")).toContain("/practice/games/minimal-pairs");
  });

  it("finds a lesson by its title and says which course it belongs to", () => {
    const item = { id: "i1", title: "Integration test với Testcontainers" };
    const roadmap = { title: "Fullstack .NET", weeks: [{ items: [item, { id: "i2", title: "Docker" }] }] } as unknown as RoadmapDetail;
    expect(filterHits(buildLessonHits(roadmap), "testcontainers")).toMatchObject([{ href: "/items/i1", subtitle: "Fullstack .NET" }]);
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
