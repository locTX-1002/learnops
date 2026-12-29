import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUG_HUNT_CASES,
  BUG_HUNT_PLAY_KEY,
  formatCountdown,
  initialBugHuntState,
  nextBugCase,
  pickBugFix,
  pickBugLine,
  shuffleFixes,
  toPlayPayload,
} from "@/features/bug-hunt/bug-hunt-data";
import { BUG_HUNT_TEXTS } from "@/features/bug-hunt/bug-hunt-texts";

const BUG_HUNT_DIR = path.resolve(import.meta.dirname, "../src/features/bug-hunt");

describe("thử thách tìm dòng lỗi trong 2 phút", () => {
  it("mỗi tình huống có đúng 1 dòng lỗi và đúng 1 cách sửa chính xác", () => {
    expect(BUG_HUNT_CASES).toHaveLength(5);
    const keys = new Set<string>();
    for (const item of BUG_HUNT_CASES) {
      expect(keys.has(item.key)).toBe(false);
      keys.add(item.key);
      expect(item.lines.some((l) => l.line === item.bugLine)).toBe(true);
      expect(item.fixes.filter((f) => f.correct)).toHaveLength(1);
    }
  });

  it("chuyển trạng thái chọn sai, chọn đúng dòng, sửa lỗi và tạo payload item_plays", () => {
    const first = BUG_HUNT_CASES[0]!;
    let state = initialBugHuntState(true);
    expect(state.lastFeedbackTone).toBeNull();

    state = pickBugLine(state, first, 1);
    expect(state.step).toBe("pick_line");
    expect(state.currentMisses).toBe(1);
    expect(state.lastWrongLine).toBe(1);
    expect(state.lastFeedbackTone).toBe("warn");

    state = pickBugLine(state, first, first.bugLine);
    expect(state.step).toBe("pick_fix");
    expect(state.lastWrongLine).toBeNull();
    expect(state.lastFeedbackTone).toBe("good");

    const wrongFix = first.fixes.find((f) => !f.correct)!;
    state = pickBugFix(state, first, wrongFix.id);
    expect(state.step).toBe("pick_fix");
    expect(state.currentMisses).toBe(2);
    expect(state.lastFeedbackTone).toBe("warn");

    const rightFix = first.fixes.find((f) => f.correct)!;
    state = pickBugFix(state, first, rightFix.id);
    expect(state.step).toBe("solved");
    expect(state.lastFeedbackTone).toBe("good");
    expect(toPlayPayload(state)).toEqual({
      playKey: BUG_HUNT_PLAY_KEY,
      results: [{ key: first.key, misses: 2 }],
    });
    expect(toPlayPayload({ ...state, results: [{ key: first.key, misses: 150 }] }).results).toEqual([
      { key: first.key, misses: 99 },
    ]);

    state = nextBugCase(state, BUG_HUNT_CASES.length);
    expect(state.caseIndex).toBe(1);
    expect(state.step).toBe("pick_line");
    expect(state.currentMisses).toBe(0);
    expect(state.lastFeedbackTone).toBeNull();
    expect(formatCountdown(120)).toBe("02:00");
    expect(formatCountdown(-5)).toBe("00:00");
  });

  it("trộn cố định thứ tự đáp án, không cố định vị trí đúng và chấm theo id", () => {
    const correctIndices: number[] = [];
    for (const item of BUG_HUNT_CASES) {
      const firstRun = shuffleFixes(item);
      const secondRun = shuffleFixes(item);
      expect(firstRun.map((fix) => fix.id)).toEqual(secondRun.map((fix) => fix.id));
      expect(firstRun.map((fix) => fix.id).sort()).toEqual(item.fixes.map((fix) => fix.id).sort());
      correctIndices.push(firstRun.findIndex((fix) => fix.correct));
    }
    expect(new Set(correctIndices).size).toBeGreaterThan(1);
    expect(correctIndices.every((idx) => idx === 0)).toBe(false);

    const caseWithShuffledWrongFirst = BUG_HUNT_CASES.find((item) => !shuffleFixes(item)[0]?.correct)!;
    const shuffled = shuffleFixes(caseWithShuffledWrongFirst);
    const rightFix = shuffled.find((fix) => fix.correct)!;
    let state = pickBugLine(initialBugHuntState(true), caseWithShuffledWrongFirst, caseWithShuffledWrongFirst.bugLine);

    state = pickBugFix(state, caseWithShuffledWrongFirst, shuffled[0]!.id);
    expect(state.step).toBe("pick_fix");
    expect(state.lastFeedbackTone).toBe("warn");

    state = pickBugFix(state, caseWithShuffledWrongFirst, rightFix.id);
    expect(state.step).toBe("solved");
    expect(state.lastFeedbackTone).toBe("good");
  });

  it("đủ khóa song ngữ vi/en, không dùng gạch dài và không inline style", () => {
    expect(Object.keys(BUG_HUNT_TEXTS.en).sort()).toEqual(Object.keys(BUG_HUNT_TEXTS.vi).sort());
    for (const value of [...Object.values(BUG_HUNT_TEXTS.vi), ...Object.values(BUG_HUNT_TEXTS.en)]) {
      expect(value).not.toBe("");
      expect(value).not.toMatch(/[–—]/);
    }
    for (const item of BUG_HUNT_CASES) {
      const texts = [
        item.title.vi,
        item.title.en,
        item.scenario.vi,
        item.scenario.en,
        item.takeaway.vi,
        item.takeaway.en,
        ...item.fixes.flatMap((f) => [f.label.vi, f.label.en, f.feedback.vi, f.feedback.en]),
      ];
      for (const value of texts) {
        expect(value).not.toMatch(/[–—]/);
      }
    }
    const tsx = readFileSync(path.join(BUG_HUNT_DIR, "bug-hunt-game.tsx"), "utf8");
    expect(tsx).not.toMatch(/\bstyle=/);
  });
});
