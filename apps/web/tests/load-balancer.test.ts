import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyControlProp,
  buildPlaySubmission,
  clampMisses,
  createInitialState,
  cycleSwitchMode,
  evaluateInstant,
  MAX_MISSES,
  pauseSimulation,
  PLAY_KEY,
  resetSimulation,
  startSimulation,
  stepSimulation,
  TOTAL_DURATION_SECONDS,
  WAVES,
  type SimulationState,
} from "@/features/load-balancer/load-balancer-data";
import { LOAD_BALANCER_TEXTS } from "@/features/load-balancer/load-balancer-texts";
import { buildQuickActions, filterHits } from "@/features/search/search-data";
import { SEARCH_TEXTS } from "@/features/search/search-texts";

const FEATURE_DIR = path.resolve(import.meta.dirname, "../src/features/load-balancer");

describe("load-balancer simulation engine", () => {
  it("cycles switch mode cleanly A -> round-robin -> B -> A", () => {
    expect(cycleSwitchMode("server-a")).toBe("round-robin");
    expect(cycleSwitchMode("round-robin")).toBe("server-b");
    expect(cycleSwitchMode("server-b")).toBe("server-a");
  });

  it("wave 1 (round-robin-split): switching to round-robin eliminates 503 overload", () => {
    const wave = WAVES[0]!;
    const bad = evaluateInstant(wave, {
      switchMode: "server-a",
      cacheEnabled: false,
      indexEnabled: false,
      rateLimitEnabled: false,
    });
    const good = evaluateInstant(wave, wave.recommended);

    expect(bad.error503Rps).toBeGreaterThan(20);
    expect(bad.serverAOverloaded).toBe(true);
    expect(good.error503Rps).toBe(0);
    expect(good.serverAOverloaded).toBe(false);
    expect(good.serverBOverloaded).toBe(false);
    expect(good.latencyMs).toBeLessThan(bad.latencyMs);
  });

  it("wave 2 (redis-cache-shield): enabling cache cuts 503s and latency sharply", () => {
    const wave = WAVES[1]!;
    const bad = evaluateInstant(wave, {
      switchMode: "round-robin",
      cacheEnabled: false,
      indexEnabled: false,
      rateLimitEnabled: false,
    });
    const good = evaluateInstant(wave, wave.recommended);

    expect(bad.error503Rps).toBeGreaterThan(30);
    expect(good.cacheHitRps).toBeGreaterThan(80);
    expect(good.error503Rps).toBe(0);
    expect(good.latencyMs).toBeLessThan(bad.latencyMs);
  });

  it("wave 3 (db-index-boost): enabling DB index ring slashes latency and relieves backpressure", () => {
    const wave = WAVES[2]!;
    const bad = evaluateInstant(wave, {
      switchMode: "round-robin",
      cacheEnabled: true,
      indexEnabled: false,
      rateLimitEnabled: false,
    });
    const good = evaluateInstant(wave, wave.recommended);

    expect(bad.dbLoad).toBeGreaterThan(1);
    expect(bad.latencyMs).toBeGreaterThan(350);
    expect(good.dbLoad).toBeLessThan(bad.dbLoad);
    expect(good.latencyMs).toBeLessThan(bad.latencyMs * 0.4);
    expect(good.error503Rps).toBe(0);
  });

  it("wave 4 (rate-limit-guard): lowering crossing gate blocks 429 flood and prevents 503s", () => {
    const wave = WAVES[3]!;
    const bad = evaluateInstant(wave, {
      switchMode: "round-robin",
      cacheEnabled: true,
      indexEnabled: true,
      rateLimitEnabled: false,
    });
    const good = evaluateInstant(wave, wave.recommended);

    expect(bad.blocked429Rps).toBe(0);
    expect(bad.error503Rps).toBeGreaterThan(50);
    expect(good.blocked429Rps).toBeGreaterThan(120);
    expect(good.error503Rps).toBe(0);
    expect(good.latencyMs).toBeLessThan(bad.latencyMs);
  });

  it("completes all 4 waves cleanly with recommended controls and 0 misses", () => {
    let state: SimulationState = startSimulation(createInitialState());
    for (let tick = 0; tick < TOTAL_DURATION_SECONDS * 20; tick++) {
      if (state.phase !== "running") break;
      const target = WAVES[state.waveIndex]!.recommended;
      if (state.controls.switchMode !== target.switchMode) state = applyControlProp(state, "switch");
      if (state.controls.cacheEnabled !== target.cacheEnabled) state = applyControlProp(state, "cache");
      if (state.controls.indexEnabled !== target.indexEnabled) state = applyControlProp(state, "index");
      if (state.controls.rateLimitEnabled !== target.rateLimitEnabled) state = applyControlProp(state, "ratelimit");
      state = stepSimulation(state, 0.1);
    }

    expect(state.phase).toBe("won");
    expect(state.health).toBe(100);
    const submission = buildPlaySubmission(state);
    expect(submission.playKey).toBe(PLAY_KEY);
    expect(submission.results).toHaveLength(4);
    for (const item of submission.results) {
      expect(item.key).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(item.key.length).toBeLessThanOrEqual(40);
      expect(item.misses).toBeGreaterThanOrEqual(0);
      expect(item.misses).toBeLessThanOrEqual(MAX_MISSES);
    }
  });

  it("fails when player neglects overload and pauses/resets cleanly", () => {
    let state = startSimulation(createInitialState());
    for (let i = 0; i < 400 && state.phase === "running"; i++) {
      state = stepSimulation(state, 0.1);
    }
    expect(state.phase).toBe("failed");
    expect(state.health).toBe(0);
    const submission = buildPlaySubmission(state);
    expect(submission.results[0]!.misses).toBeGreaterThan(0);

    const paused = pauseSimulation(startSimulation(resetSimulation()));
    expect(paused.phase).toBe("paused");
    expect(stepSimulation(paused, 0.2).totalElapsed).toBe(0);
  });

  it("clamps misses strictly to 0..99 (PlayPolicy.cs compliance) and ignores non-finite dt", () => {
    expect(clampMisses(-5)).toBe(0);
    expect(clampMisses(Number.NaN)).toBe(0);
    expect(clampMisses(12.6)).toBe(13);
    expect(clampMisses(400)).toBe(99);

    const running = startSimulation(createInitialState());
    expect(stepSimulation(running, Number.NaN)).toBe(running);
    expect(stepSimulation(running, Number.POSITIVE_INFINITY)).toBe(running);
  });
});

describe("load-balancer copy, search entry, and CSP hygiene", () => {
  it("has full vi/en key parity and forbids en/em dashes and legacy terms", () => {
    expect(Object.keys(LOAD_BALANCER_TEXTS.en).sort()).toEqual(
      Object.keys(LOAD_BALANCER_TEXTS.vi).sort(),
    );
    for (const locale of ["vi", "en"] as const) {
      for (const [key, value] of Object.entries(LOAD_BALANCER_TEXTS[locale])) {
        expect(value.trim(), `${locale}.${key}`).not.toBe("");
        expect(value, `${locale}.${key}`).not.toMatch(/[–—]/);
        expect(value, `${locale}.${key}`).not.toMatch(/SM-2|AI Quiz|10 hành động/i);
      }
    }
    expect(Object.keys(SEARCH_TEXTS.en).sort()).toEqual(Object.keys(SEARCH_TEXTS.vi).sort());
  });

  it("is reachable from Ctrl+K quick search without breaking roadmap queries", () => {
    expect(filterHits(buildQuickActions("vi"), "load balancer").map((h) => h.href)).toEqual([
      "/practice/load-balancer",
    ]);
    expect(filterHits(buildQuickActions("en"), "dispatch").map((h) => h.href)).toEqual([
      "/practice/load-balancer",
    ]);
    expect(filterHits(buildQuickActions("vi"), "lo trinh").map((h) => h.href)).toEqual([
      "/roadmaps",
    ]);
  });

  it("contains zero inline style attributes in TSX/TS source", () => {
    for (const file of [
      "load-balancer-page.tsx",
      "load-balancer-scene.ts",
      "load-balancer-data.ts",
      "load-balancer-texts.ts",
    ]) {
      const source = readFileSync(path.join(FEATURE_DIR, file), "utf8");
      expect(source, file).not.toMatch(/\bstyle\s*=/);
      expect(source, file).not.toMatch(/\.style\./);
    }
  });
});
