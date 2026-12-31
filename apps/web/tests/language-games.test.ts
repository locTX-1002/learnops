import { describe, expect, it } from "vitest";
import {
  buildToneSandhiTrack,
  createMissMap,
  formatTonePair,
  incrementMiss,
  KANA_MATCH_ITEMS,
  KANA_MATCH_KEYS,
  KANA_MATCH_PLAY_KEY,
  MINIMAL_PAIRS_ITEMS,
  MINIMAL_PAIRS_KEYS,
  MINIMAL_PAIRS_PLAY_KEY,
  sameTonePair,
  syllableContourPoints,
  TONE_SANDHI_ITEMS,
  TONE_SANDHI_KEYS,
  TONE_SANDHI_PLAY_KEY,
  toOrderedResults,
  updateCombo,
} from "@/features/play/language-games-data";
import { isPlayable } from "@/features/play/play-keys";

describe("language mini-games contract and helpers", () => {
  it("registers all 3 new games as playable keys", () => {
    expect(isPlayable(MINIMAL_PAIRS_PLAY_KEY)).toBe(true);
    expect(isPlayable(KANA_MATCH_PLAY_KEY)).toBe(true);
    expect(isPlayable(TONE_SANDHI_PLAY_KEY)).toBe(true);
  });

  it("matches the exact backend key contract (6 + 6 + 5 = 17 keys)", () => {
    expect(MINIMAL_PAIRS_KEYS).toEqual([
      "ship-sheep",
      "live-leave",
      "bat-bet",
      "light-right",
      "think-sink",
      "full-fool",
    ]);
    expect(KANA_MATCH_KEYS).toEqual([
      "shi-tsu",
      "so-n",
      "nu-me",
      "ne-re",
      "a-o",
      "ka-ga",
    ]);
    expect(TONE_SANDHI_KEYS).toEqual([
      "ni-hao",
      "bu-dui",
      "yi-ge",
      "yi-tian",
      "hen-hao",
    ]);
    expect(MINIMAL_PAIRS_KEYS.length + KANA_MATCH_KEYS.length + TONE_SANDHI_KEYS.length).toBe(17);
  });

  it("provides valid unique datasets and sandhi choices including spoken target", () => {
    for (const pair of MINIMAL_PAIRS_ITEMS) {
      expect(pair.a.word).not.toBe(pair.b.word);
      expect(pair.a.ipaUs.startsWith("/")).toBe(true);
      expect(pair.b.ipaGb.startsWith("/")).toBe(true);
    }
    for (const kana of KANA_MATCH_ITEMS) {
      expect(kana.a.kana).not.toBe(kana.b.kana);
      expect(kana.a.romaji).not.toBe(kana.b.romaji);
      expect(kana.a.strokeTipEn.length).toBeGreaterThan(5);
      expect(kana.b.strokeTipVi.length).toBeGreaterThan(5);
    }
    for (const item of TONE_SANDHI_ITEMS) {
      expect(sameTonePair(item.originalTones, item.spokenTones)).toBe(false);
      expect(item.choices.some((choice) => sameTonePair(choice, item.spokenTones))).toBe(true);
      expect(new Set(item.choices.map(formatTonePair)).size).toBe(item.choices.length);
      expect(item.ruleCode).not.toMatch(/[–—]/);
    }
  });

  it("tracks misses per key cleanly and clamps to 99", () => {
    let misses = createMissMap(MINIMAL_PAIRS_KEYS);
    misses = incrementMiss(misses, "ship-sheep");
    misses = incrementMiss(misses, "ship-sheep");
    for (let i = 0; i < 120; i++) {
      misses = incrementMiss(misses, "full-fool");
    }
    const results = toOrderedResults(MINIMAL_PAIRS_KEYS, misses);
    expect(results).toEqual([
      { key: "ship-sheep", misses: 2 },
      { key: "live-leave", misses: 0 },
      { key: "bat-bet", misses: 0 },
      { key: "light-right", misses: 0 },
      { key: "think-sink", misses: 0 },
      { key: "full-fool", misses: 99 },
    ]);
  });

  it("updates combo streak and preserves best combo", () => {
    let combo = { current: 0, best: 0 };
    combo = updateCombo(combo, true);
    combo = updateCombo(combo, true);
    combo = updateCombo(combo, true);
    expect(combo).toEqual({ current: 3, best: 3 });
    combo = updateCombo(combo, false);
    expect(combo).toEqual({ current: 0, best: 3 });
    combo = updateCombo(combo, true);
    expect(combo).toEqual({ current: 1, best: 3 });
  });

  it("builds a valid PlayPolicy track and SVG contour points for tone-sandhi", () => {
    const track = buildToneSandhiTrack(TONE_SANDHI_ITEMS);
    expect(track.length).toBeGreaterThanOrEqual(2);
    expect(track.length).toBeLessThanOrEqual(400);
    expect(track.every((v) => Number.isInteger(v) && v >= 0 && v <= 100)).toBe(true);

    const pts = syllableContourPoints(2, 34, 178, 18, 118, 10).split(" ");
    expect(pts).toHaveLength(11);
    for (const pt of pts) {
      const [x, y] = pt.split(",").map(Number);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});
