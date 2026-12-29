import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectCriterionItemIds,
  mergePreflightErrors,
  parseCheckedPreflight,
  toggleCheckedPreflight,
} from "@/features/homeworks/error-preflight-data";
import { PREFLIGHT_TEXTS } from "@/features/homeworks/error-preflight-texts";

const HW_DIR = path.resolve(import.meta.dirname, "../src/features/homeworks");

describe("nhắc lỗi cũ trước khi làm bài tập", () => {
  it("gom mã mục học không trùng, bỏ null và giới hạn tối đa 5 mục", () => {
    const ids = collectCriterionItemIds([
      { id: "c1", title: "1", isMet: false, itemId: "i1", itemTitle: "A" },
      { id: "c2", title: "2", isMet: false, itemId: null, itemTitle: null },
      { id: "c3", title: "3", isMet: false, itemId: "i1", itemTitle: "A" },
      { id: "c4", title: "4", isMet: false, itemId: "i2", itemTitle: "B" },
      { id: "c5", title: "5", isMet: false, itemId: "i3", itemTitle: "C" },
      { id: "c6", title: "6", isMet: false, itemId: "i4", itemTitle: "D" },
      { id: "c7", title: "7", isMet: false, itemId: "i5", itemTitle: "E" },
      { id: "c8", title: "8", isMet: false, itemId: "i6", itemTitle: "F" },
    ]);
    expect(ids).toEqual(["i1", "i2", "i3", "i4", "i5"]);
  });

  it("gộp lỗi trùng id, xếp mới nhất trước và cắt tối đa 3 lỗi", () => {
    const merged = mergePreflightErrors([
      [
        { id: "e1", symptom: "Cũ", tags: [], itemTitle: "A", updatedAt: "2026-12-20T00:00:00Z" },
        { id: "e2", symptom: "Mới nhất", tags: ["ef"], itemTitle: "A", updatedAt: "2026-12-29T00:00:00Z" },
      ],
      [
        { id: "e2", symptom: "Trùng", tags: [], itemTitle: "B", updatedAt: "2026-12-29T00:00:00Z" },
        { id: "e3", symptom: "Vừa", tags: ["sql"], itemTitle: "B", updatedAt: "2026-12-25T00:00:00Z" },
        { id: "e4", symptom: "Rất cũ", tags: [], itemTitle: "B", updatedAt: "2026-12-10T00:00:00Z" },
      ],
    ]);
    expect(merged.map((e) => e.id)).toEqual(["e2", "e3", "e1"]);
  });

  it("bật/tắt tích lỗi và đọc localStorage lỗi an toàn", () => {
    expect(toggleCheckedPreflight([], "e1")).toEqual(["e1"]);
    expect(toggleCheckedPreflight(["e1", "e2"], "e1")).toEqual(["e2"]);
    expect(parseCheckedPreflight(null)).toEqual([]);
    expect(parseCheckedPreflight("{bad-json")).toEqual([]);
    expect(parseCheckedPreflight(JSON.stringify(["e1", 123, "", "e1", "e2"]))).toEqual(["e1", "e2"]);
  });

  it("đủ khóa song ngữ vi/en, không gạch dài và không inline style", () => {
    expect(Object.keys(PREFLIGHT_TEXTS.en).sort()).toEqual(Object.keys(PREFLIGHT_TEXTS.vi).sort());
    for (const value of [...Object.values(PREFLIGHT_TEXTS.vi), ...Object.values(PREFLIGHT_TEXTS.en)]) {
      expect(value).not.toBe("");
      expect(value).not.toMatch(/[–—]/);
    }
    const tsx = readFileSync(path.join(HW_DIR, "error-preflight.tsx"), "utf8");
    expect(tsx).not.toMatch(/\bstyle=/);
  });
});
