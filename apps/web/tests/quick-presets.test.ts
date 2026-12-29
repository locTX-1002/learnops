import { describe, expect, it } from "vitest";
import {
  buildPresetErrorLog,
  computeQuickTagChips,
  ERROR_LOG_PRESET_TEXTS,
  ERROR_LOG_PRESETS,
} from "@/features/error-logs/error-log-presets";
import { applyMarkdownAction, insertMarkdownTemplate } from "@/features/markdown/markdown-edit";
import { MARKDOWN_TEXTS } from "@/features/markdown/markdown-texts";

describe("công cụ bấm nhanh 1 chạm cho ghi chú và nhật ký lỗi", () => {
  it("chèn checklist và bảng markdown đúng vị trí", () => {
    expect(applyMarkdownAction("task 1\ntask 2", 0, 13, "checklist", "vi").value).toBe("- [ ] task 1\n- [ ] task 2");
    expect(applyMarkdownAction("", 0, 0, "checklist", "en").value).toBe("- [ ] task");
    expect(applyMarkdownAction("", 0, 0, "table", "vi").value).toContain("| Cột A | Cột B |");
    expect(applyMarkdownAction("Intro", 5, 5, "table", "en").value).toContain("\n| Column A | Column B |");
  });

  it("chèn mẫu ghi chú không ghi đè chữ cũ đang soạn", () => {
    const empty = insertMarkdownTemplate("", "summary", "vi");
    expect(empty.value).toContain("## Ý chính");
    const appended = insertMarkdownTemplate("Ghi chú cũ", "checklist", "en");
    expect(appended.value.startsWith("Ghi chú cũ\n\n## Review checklist")).toBe(true);
  });

  it("gộp tag nhanh, loại trùng, loại tag đang chọn và giới hạn số lượng", () => {
    const chips = computeQuickTagChips(["api", "sql"], ["custom", "API", "react", "custom"], 5);
    expect(chips).toEqual(["custom", "react", "auth", "docker", "async"]);
  });

  it("preset nhật ký lỗi điền sẵn mẫu nguyên nhân/cách sửa/tag nhưng giữ symptom rỗng", () => {
    const api = buildPresetErrorLog("api", "item-1", "Controller", "vi");
    expect(api.symptom).toBe("");
    expect(api.tags).toEqual(["api"]);
    expect(api.itemId).toBe("item-1");
    expect(api.rootCauseMd).toContain("Endpoint");

    const unknown = buildPresetErrorLog("does-not-exist", null, null, "en");
    expect(unknown.tags).toEqual([]);
    expect(unknown.rootCauseMd).toBe("");
  });

  it("đủ khóa song ngữ vi/en và không dùng gạch dài", () => {
    expect(Object.keys(MARKDOWN_TEXTS.en).sort()).toEqual(Object.keys(MARKDOWN_TEXTS.vi).sort());
    for (const value of [...Object.values(ERROR_LOG_PRESET_TEXTS.vi), ...Object.values(ERROR_LOG_PRESET_TEXTS.en)]) {
      expect(value).not.toMatch(/[–—]/);
    }
    for (const preset of ERROR_LOG_PRESETS) {
      expect(preset.label.vi).not.toMatch(/[–—]/);
      expect(preset.label.en).not.toMatch(/[–—]/);
    }
  });
});
