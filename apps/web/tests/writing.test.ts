import { describe, expect, it } from "vitest";
import {
  HANZI_CHARS,
  HIRAGANA_CHARS,
  KATAKANA_CHARS,
  WRITING_DECKS,
  getWritingDeck,
} from "@/features/writing/writing-decks";
import {
  computeInkOverlap,
  dilateMask,
  gradeOverlap,
  rasterizeToBinaryMask,
} from "@/features/writing/writing-score";
import { WRITING_TEXTS } from "@/features/writing/writing-texts";

function makeMask(width: number, height: number, fill: (x: number, y: number) => boolean): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      mask[y * width + x] = fill(x, y) ? 1 : 0;
    }
  }
  return mask;
}

describe("writing ink overlap scoring", () => {
  it("converts RGBA alpha buffer into binary 0/1 mask with threshold", () => {
    const rgba = new Uint8ClampedArray([
      0, 0, 0, 0,
      255, 0, 0, 40,
      0, 255, 0, 41,
      0, 0, 255, 255,
    ]);
    expect(Array.from(rasterizeToBinaryMask(rgba, 40))).toEqual([0, 0, 1, 1]);
  });

  it("dilates single active pixel into expected square neighborhood", () => {
    const mask = makeMask(5, 5, (x, y) => x === 2 && y === 2);
    const dilated = dilateMask(mask, 5, 5, 1);
    expect(dilated.reduce((sum, v) => sum + v, 0)).toBe(9);
    expect(dilated[0]).toBe(0);
    expect(dilated[1 * 5 + 1]).toBe(1);
    expect(dilated[3 * 5 + 3]).toBe(1);
  });

  it("returns empty score when learner ink is empty", () => {
    const target = makeMask(20, 20, (x, y) => y === 10 && x >= 4 && x <= 16);
    const user = new Uint8Array(20 * 20);
    expect(computeInkOverlap(user, target, 20, 20, 1)).toEqual({
      coveragePct: 0,
      outsidePct: 0,
      matchScore: 0,
      inkPixels: 0,
      targetPixels: 13,
      hitTargetPixels: 0,
      outsideInkPixels: 0,
      grade: "empty",
    });
  });

  it("scores exact match at 100% coverage, 0% outside, and grade great", () => {
    const target = makeMask(30, 30, (x, y) => y >= 13 && y <= 16 && x >= 5 && x <= 25);
    const result = computeInkOverlap(target, target, 30, 30, 1);
    expect(result.coveragePct).toBe(100);
    expect(result.outsidePct).toBe(0);
    expect(result.matchScore).toBe(100);
    expect(result.grade).toBe("great");
  });

  it("forgives slight 1px wobble within tolerance radius", () => {
    const target = makeMask(24, 24, (x, y) => y === 10 && x >= 4 && x <= 19);
    const shifted = makeMask(24, 24, (x, y) => y === 11 && x >= 4 && x <= 19);
    const result = computeInkOverlap(shifted, target, 24, 24, 2);
    expect(result.coveragePct).toBe(100);
    expect(result.outsidePct).toBe(0);
    expect(result.matchScore).toBe(100);
  });

  it("penalizes flooding the entire canvas instead of tracing", () => {
    const target = makeMask(30, 30, (x, y) => y === 15 && x >= 6 && x <= 24);
    const flooded = new Uint8Array(30 * 30).fill(1);
    const result = computeInkOverlap(flooded, target, 30, 30, 1);
    expect(result.coveragePct).toBe(100);
    expect(result.outsidePct).toBeGreaterThan(80);
    expect(result.matchScore).toBeLessThan(35);
    expect(result.grade).toBe("practice");
  });

  it("scores completely misplaced stroke as low coverage and high outside ink", () => {
    const target = makeMask(30, 30, (x, y) => y === 5 && x >= 5 && x <= 20);
    const wrong = makeMask(30, 30, (x, y) => y === 25 && x >= 5 && x <= 20);
    const result = computeInkOverlap(wrong, target, 30, 30, 1);
    expect(result.coveragePct).toBe(0);
    expect(result.outsidePct).toBe(100);
    expect(result.matchScore).toBe(0);
    expect(result.grade).toBe("practice");
  });

  it("throws when mask dimensions do not match width * height", () => {
    expect(() => computeInkOverlap(new Uint8Array(4), new Uint8Array(9), 2, 2)).toThrow(
      /Mask size mismatch/,
    );
  });

  it("classifies grades consistently at boundaries", () => {
    expect(gradeOverlap(0, 0, 0)).toBe("empty");
    expect(gradeOverlap(75, 30, 10)).toBe("great");
    expect(gradeOverlap(50, 50, 10)).toBe("good");
    expect(gradeOverlap(49, 10, 10)).toBe("practice");
    expect(gradeOverlap(90, 60, 10)).toBe("practice");
  });
});

describe("writing decks and bilingual copy", () => {
  it("contains all required curated HSK1 Hanzi, Hiragana, and Katakana characters with unique ids", () => {
    expect(HANZI_CHARS.length).toBe(20);
    expect(HIRAGANA_CHARS.length).toBe(20);
    expect(KATAKANA_CHARS.length).toBe(12);
    expect(KATAKANA_CHARS.map((c) => c.char)).toEqual(
      expect.arrayContaining(["シ", "ツ", "ソ", "ン"]),
    );

    const all = WRITING_DECKS.flatMap((d) => d.chars);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    for (const entry of all) {
      expect(entry.char.length).toBe(1);
      expect(entry.reading.trim().length).toBeGreaterThan(0);
      expect(entry.meaning.vi.trim().length).toBeGreaterThan(0);
      expect(entry.meaning.en.trim().length).toBeGreaterThan(0);
      expect(entry.strokes).toBeGreaterThanOrEqual(1);
      expect(entry.tip.vi.trim().length).toBeGreaterThan(0);
      expect(entry.tip.en.trim().length).toBeGreaterThan(0);
      expect(entry.tip.vi + entry.tip.en + entry.meaning.vi + entry.meaning.en).not.toMatch(/[–—]/);
    }
    expect(getWritingDeck("katakana").lang).toBe("ja-JP");
    expect(getWritingDeck("hanzi").lang).toBe("zh-CN");
  });

  it("keeps vi and en UI copy aligned with zero en/em dashes", () => {
    const viKeys = Object.keys(WRITING_TEXTS.vi).sort();
    const enKeys = Object.keys(WRITING_TEXTS.en).sort();
    expect(enKeys).toEqual(viKeys);
    for (const key of viKeys as (keyof typeof WRITING_TEXTS.vi)[]) {
      expect(WRITING_TEXTS.vi[key]).not.toBe("");
      expect(WRITING_TEXTS.en[key]).not.toBe("");
      expect(WRITING_TEXTS.vi[key] + WRITING_TEXTS.en[key]).not.toMatch(/[–—]/);
    }
  });
});
