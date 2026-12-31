import { describe, expect, it } from "vitest";
import {
  buildOrderedResults,
  checkBeatSelection,
  CI_DOMINO_ITEMS,
  CI_DOMINO_KEYS,
  GIT_CONFLICT_ITEMS,
  GIT_CONFLICT_KEYS,
  isCiOrderCorrect,
  isSwitchyardOrderCorrect,
  SHADOWING_BEAT_ITEMS,
  SHADOWING_BEAT_KEYS,
  SQL_OPTIMIZER_ITEMS,
  SQL_OPTIMIZER_KEYS,
  STROKE_RACE_ITEMS,
  STROKE_RACE_KEYS,
  SWITCHYARD_ITEMS,
  SWITCHYARD_KEYS,
} from "@/features/play/six-games-data";
import { isPlayable } from "@/features/play/play-keys";

describe("Six new interactive mini-games contract and engines", () => {
  it("registers all 6 play keys in play-keys.ts", () => {
    for (const key of [
      "stroke-race",
      "shadowing-beat",
      "sentence-switchyard",
      "git-conflict",
      "sql-optimizer",
      "ci-domino",
    ]) {
      expect(isPlayable(key), key).toBe(true);
    }
  });

  it("matches backend PlayPolicy question keys exactly with 28 unique keys", () => {
    expect(STROKE_RACE_KEYS).toEqual(["hanzi-ri", "hanzi-ben", "hanzi-shui", "kana-shi", "kana-tsu", "kana-so"]);
    expect(SHADOWING_BEAT_KEYS).toEqual(["daily-morning", "daily-commute", "daily-standup", "daily-coffee", "daily-wrap"]);
    expect(SWITCHYARD_KEYS).toEqual(["ja-intro-wa", "ja-cafe-de", "ja-book-wo", "zh-today-study", "en-train-leaves"]);
    expect(GIT_CONFLICT_KEYS).toEqual(["config-port-merge", "migration-order", "auth-middleware-keep-both", "env-secret-strip"]);
    expect(SQL_OPTIMIZER_KEYS).toEqual(["add-fk-index", "fix-n-plus-one-include", "use-as-no-tracking", "sargable-date-range"]);
    expect(CI_DOMINO_KEYS).toEqual(["stage-lint-first", "stage-test-before-build", "stage-scan-before-deploy", "stage-fail-fast-gate"]);

    const total =
      STROKE_RACE_ITEMS.length +
      SHADOWING_BEAT_ITEMS.length +
      SWITCHYARD_ITEMS.length +
      GIT_CONFLICT_ITEMS.length +
      SQL_OPTIMIZER_ITEMS.length +
      CI_DOMINO_ITEMS.length;
    expect(total).toBe(28);
  });

  it("validates Shadowing beat selection regardless of tap order", () => {
    const item = SHADOWING_BEAT_ITEMS[0]!;
    expect(checkBeatSelection([5, 1, 4, 3], item.stressedIndices)).toBe(true);
    expect(checkBeatSelection([1, 3], item.stressedIndices)).toBe(false);
    expect(checkBeatSelection([0, 1, 3, 4, 5], item.stressedIndices)).toBe(false);
  });

  it("validates Sentence Switchyard and CI Domino exact ordering", () => {
    for (const item of SWITCHYARD_ITEMS) {
      expect(isSwitchyardOrderCorrect(item.expectedOrder, item), item.key).toBe(true);
      expect(isSwitchyardOrderCorrect([...item.expectedOrder].reverse(), item), item.key).toBe(false);
      for (const order of item.otherOrders ?? []) {
        expect([...order].sort(), item.key).toEqual([...item.expectedOrder].sort());
        expect(isSwitchyardOrderCorrect(order, item), item.key).toBe(true);
      }
    }
    for (const item of CI_DOMINO_ITEMS) {
      expect(isCiOrderCorrect(item.expectedOrder, item), item.key).toBe(true);
      expect(isCiOrderCorrect([], item), item.key).toBe(false);
    }
  });

  it("every Git Conflict and SQL Optimizer item has exactly one correct option and SQL drops latency", () => {
    for (const item of GIT_CONFLICT_ITEMS) {
      expect(item.options.filter((o) => o.correct)).toHaveLength(1);
    }
    for (const item of SQL_OPTIMIZER_ITEMS) {
      const winners = item.options.filter((o) => o.correct);
      expect(winners).toHaveLength(1);
      expect(winners[0]!.latencyMs).toBeLessThanOrEqual(item.targetMs);
      expect(winners[0]!.latencyMs).toBeLessThan(item.baselineMs);
    }
  });

  it("builds ordered PlayResult arrays preserving miss counts", () => {
    expect(buildOrderedResults(["a", "b", "c"], { b: 2 })).toEqual([
      { key: "a", misses: 0 },
      { key: "b", misses: 2 },
      { key: "c", misses: 0 },
    ]);
  });
});
