import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { placeFromDetail } from "@/features/items/use-lesson-place";
import { normalizeLanguage, tokenizeCode } from "@/features/markdown/highlight";
import { Markdown } from "@/features/markdown/markdown";
import { applyMarkdownAction, shortcutToAction } from "@/features/markdown/markdown-edit";
import { MARKDOWN_TEXTS } from "@/features/markdown/markdown-texts";
import { buildQuickActions, filterHits, normalizeSearchText } from "@/features/search/search-data";
import { SEARCH_TEXTS } from "@/features/search/search-texts";

describe("tô màu cú pháp markdown an toàn CSP", () => {
  it.each([
    ["csharp", 'public sealed class User // note\n{ var s = "hi"; var n = 42; }'],
    ["ts", "const count: number = 3; // comment\nexport function greet(name: string) { return `hi ${name}`; }"],
    ["sql", "SELECT id, name FROM notes -- comment\nWHERE user_id = 'abc' LIMIT 5;"],
    ["shell", '# setup\nexport APP_ENV="prod"\ndocker compose up -d'],
    ["json", '{ "ok": true, "count": 2, "empty": null }'],
    ["python", "def solve(x):\n    # check\n    return True if x > 0 else False"],
  ])("giữ nguyên vẹn văn bản nguồn cho ngôn ngữ %s", (lang, code) => {
    const tokens = tokenizeCode(code, lang);
    expect(tokens.map((t) => t.text).join("")).toBe(code);
    expect(tokens.some((t) => t.kind === "keyword")).toBe(true);
  });

  it.each([
    ["shell", 'echo $#\nif true; then echo ok; fi'],
    ["yaml", "url: http://x/#a\nok: true"],
  ])("dấu # giữa từ trong %s không phải ghi chú", (lang, code) => {
    expect(tokenizeCode(code, lang).some((token) => token.kind === "comment")).toBe(false);
  });

  it("nhận diện alias ngôn ngữ phổ biến", () => {
    expect(normalizeLanguage("language-cs")).toEqual({ id: "csharp", label: "C#" });
    expect(normalizeLanguage("language-tsx")).toEqual({ id: "ts", label: "TypeScript" });
    expect(normalizeLanguage("language-postgresql")).toEqual({ id: "sql", label: "SQL" });
    expect(normalizeLanguage("language-customlang")).toEqual({ id: "plain", label: "customlang" });
    expect(normalizeLanguage(undefined)).toBeNull();
  });

  it("render khối code có nhãn ngôn ngữ, nút chép và escape XSS", () => {
    const out = renderToStaticMarkup(<Markdown source={'```ts\nconst x = "<script>alert(1)</script>";\n```'} />);
    expect(out).toContain("TypeScript");
    expect(out).toContain("Chép");
    expect(out).toContain('class="language-ts"');
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("thanh công cụ và phím tắt markdown", () => {
  it("bọc vùng chọn đúng cho bold, italic, code, codeblock, link, list và heading", () => {
    expect(applyMarkdownAction("hello world", 6, 11, "bold", "vi")).toEqual({
      value: "hello **world**",
      selectionStart: 8,
      selectionEnd: 13,
    });
    expect(applyMarkdownAction("x", 0, 1, "italic", "vi").value).toBe("*x*");
    expect(applyMarkdownAction("id", 0, 2, "code", "vi").value).toBe("`id`");
    expect(applyMarkdownAction("npm test", 0, 8, "codeblock", "vi").value).toBe("```\nnpm test\n```");
    expect(applyMarkdownAction("Docs", 0, 4, "link", "vi")).toEqual({
      value: "[Docs](https://)",
      selectionStart: 7,
      selectionEnd: 15,
    });
    expect(applyMarkdownAction("one\ntwo", 0, 7, "list", "vi").value).toBe("- one\n- two");
    expect(applyMarkdownAction("Intro", 0, 5, "heading", "vi").value).toBe("## Intro");
  });

  it("nhận Ctrl/Cmd+B/I/E và không chặn Tab", () => {
    const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
    expect(shortcutToAction({ ...base, ctrlKey: true, key: "b" })).toBe("bold");
    expect(shortcutToAction({ ...base, metaKey: true, key: "I" })).toBe("italic");
    expect(shortcutToAction({ ...base, ctrlKey: true, key: "e" })).toBe("code");
    expect(shortcutToAction({ ...base, key: "Tab" })).toBeNull();
    expect(shortcutToAction({ ...base, ctrlKey: true, shiftKey: true, key: "b" })).toBeNull();
  });
});

describe("tìm nhanh toàn cục và song ngữ feature-local", () => {
  it("khớp tiếng Việt có dấu và không dấu kể cả chữ đ", () => {
    expect(normalizeSearchText("Đường sắt Lộ trình")).toBe("duong sat lo trinh");
    const actions = buildQuickActions("vi");
    expect(filterHits(actions, "lo trinh").map((hit) => hit.href)).toEqual(["/roadmaps"]);
    expect(filterHits(actions, "khoa hoc").map((hit) => hit.href)).toEqual(["/roadmaps"]);
    expect(filterHits(actions, "khong ton tai")).toEqual([]);
  });

  it("đủ khóa song ngữ vi/en và không dùng gạch dài", () => {
    for (const dict of [MARKDOWN_TEXTS, SEARCH_TEXTS]) {
      expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
      for (const [key, value] of Object.entries(dict.vi)) {
        expect(value, key).not.toBe("");
        expect(value, key).not.toMatch(/[–—]/);
      }
      for (const [key, value] of Object.entries(dict.en)) {
        expect(value, key).not.toBe("");
        expect(value, key).not.toMatch(/[–—]/);
      }
    }
  });
});

describe("chuyển đổi vị trí bài học từ API chi tiết", () => {
  it("chuyển đúng tuần, vị trí, bài kế và bài tập cuối tuần", () => {
    expect(placeFromDetail(null)).toBeNull();
    expect(placeFromDetail(undefined)).toBeNull();
    expect(
      placeFromDetail({
        weekPosition: 2,
        itemIndex: 3,
        weekItemCount: 3,
        nextItemId: "item-4",
        nextItemTitle: "Kiểm thử",
        weekHomeworkId: "hw-2",
      }),
    ).toEqual({
      week: 2,
      index: 3,
      count: 3,
      next: { id: "item-4", title: "Kiểm thử" },
      homeworkId: "hw-2",
    });
  });
});
