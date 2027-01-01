import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildPlayPayload,
  clampMisses,
  getScenario,
  isCorrectPrediction,
  MAX_PLAY_KEY_LENGTH,
  MAX_PLAY_MISSES,
  MAX_PLAY_RESULTS,
  PLAY_KEY,
  SCENARIO_IDS,
  SCENARIOS,
  STATIONS,
} from "@/features/http-microscope/http-microscope-data";
import { HTTP_MICROSCOPE_TEXTS } from "@/features/http-microscope/http-microscope-texts";
import { buildPracticeHits, filterHits } from "@/features/search/search-data";

const KEY_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FEATURE_DIR = path.resolve(import.meta.dirname, "../src/features/http-microscope");

describe("http-microscope data & PlayPolicy compliance", () => {
  it("defines 4 scenarios mapped to the expected stop stations", () => {
    expect(SCENARIOS).toHaveLength(4);
    expect(getScenario("valid-201").stopStation).toBe("db");
    expect(getScenario("valid-201").status).toBe(201);
    expect(getScenario("invalid-400").stopStation).toBe("api");
    expect(getScenario("invalid-400").status).toBe(400);
    expect(getScenario("expired-401").stopStation).toBe("bff");
    expect(getScenario("expired-401").status).toBe(401);
    expect(getScenario("conflict-409").stopStation).toBe("db");
    expect(getScenario("conflict-409").status).toBe(409);
  });

  it("marks reached/stopped/skipped hops consistently along the 4-station flow", () => {
    expect(STATIONS.map((s) => s.id)).toEqual(["browser", "bff", "api", "db"]);

    expect(getScenario("expired-401").hops.bff.stoppedHere).toBe(true);
    expect(getScenario("expired-401").hops.api.reached).toBe(false);
    expect(getScenario("expired-401").hops.db.reached).toBe(false);

    expect(getScenario("invalid-400").hops.api.stoppedHere).toBe(true);
    expect(getScenario("invalid-400").hops.db.reached).toBe(false);

    expect(getScenario("valid-201").hops.db.stoppedHere).toBe(true);
    expect(getScenario("valid-201").hops.db.reached).toBe(true);

    expect(getScenario("conflict-409").hops.db.stoppedHere).toBe(true);
    expect(getScenario("conflict-409").hops.db.reached).toBe(true);
  });

  it("clamps misses to 0..99 and outputs a valid PlayPolicy payload", () => {
    expect(clampMisses(-5)).toBe(0);
    expect(clampMisses(Number.NaN)).toBe(0);
    expect(clampMisses(3.9)).toBe(3);
    expect(clampMisses(999)).toBe(MAX_PLAY_MISSES);

    const payload = buildPlayPayload({
      "valid-201": -2,
      "invalid-400": 4,
      "expired-401": 150,
    });
    expect(payload.playKey).toBe(PLAY_KEY);
    expect(KEY_REGEX.test(payload.playKey)).toBe(true);
    expect(payload.results.length).toBeGreaterThan(0);
    expect(payload.results.length).toBeLessThanOrEqual(MAX_PLAY_RESULTS);

    for (const entry of payload.results) {
      expect(entry.key.length).toBeLessThanOrEqual(MAX_PLAY_KEY_LENGTH);
      expect(KEY_REGEX.test(entry.key)).toBe(true);
      expect(entry.misses).toBeGreaterThanOrEqual(0);
      expect(entry.misses).toBeLessThanOrEqual(MAX_PLAY_MISSES);
    }

    expect(payload.results).toEqual([
      { key: "valid-201", misses: 0 },
      { key: "invalid-400", misses: 4 },
      { key: "expired-401", misses: 99 },
      { key: "conflict-409", misses: 0 },
    ]);
  });

  it("evaluates predict challenge answers accurately", () => {
    expect(isCorrectPrediction(getScenario("expired-401"), "bff")).toBe(true);
    expect(isCorrectPrediction(getScenario("expired-401"), "api")).toBe(false);
    expect(isCorrectPrediction(getScenario("invalid-400"), "api")).toBe(true);
    expect(isCorrectPrediction(getScenario("conflict-409"), "db")).toBe(true);
    expect(isCorrectPrediction(getScenario("valid-201"), "db")).toBe(true);
  });

  it("keeps vi/en copy parity without forbidden terms or long dashes", () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    expect(Object.keys(HTTP_MICROSCOPE_TEXTS.en).sort()).toEqual(
      Object.keys(HTTP_MICROSCOPE_TEXTS.vi).sort(),
    );
    for (const [key, viVal] of Object.entries(HTTP_MICROSCOPE_TEXTS.vi)) {
      const enVal = HTTP_MICROSCOPE_TEXTS.en[key as keyof typeof HTTP_MICROSCOPE_TEXTS.en];
      expect(viVal, key).not.toBe("");
      expect(enVal, key).not.toBe("");
      expect(placeholders(enVal), key).toEqual(placeholders(viVal));
      expect(viVal + enVal, key).not.toMatch(/[–—]/);
      expect(viVal + enVal, key).not.toMatch(/SM-2|AI Quiz|10 hành động/i);
    }
  });

  it("uses zero inline style attributes for strict CSP and registers Ctrl+K action", () => {
    const pageSource = readFileSync(path.join(FEATURE_DIR, "http-microscope-page.tsx"), "utf8");
    expect(pageSource).not.toMatch(/\bstyle=/);

    const actions = buildPracticeHits("vi");
    expect(filterHits(actions, "kinh hien vi").map((hit) => hit.href)).toContain(
      "/practice/http-microscope",
    );
    expect(SCENARIO_IDS).toHaveLength(4);
  });
});
