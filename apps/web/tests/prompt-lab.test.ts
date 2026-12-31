import { describe, expect, it } from "vitest";
import { initialBugHuntState, nextBugCase, pickBugFix, pickBugLine, toPlayPayload } from "@/features/bug-hunt/bug-hunt-data";
import { PROMPT_LAB_CASES, PROMPT_LAB_PLAY_KEY } from "@/features/bug-hunt/prompt-lab-data";
import { isPlayable } from "@/features/play/play-keys";

describe("prompt-lab data and rules", () => {
  it("registers prompt-lab as a playable key with 5 unique API-synced cases", () => {
    expect(isPlayable(PROMPT_LAB_PLAY_KEY)).toBe(true);
    expect(PROMPT_LAB_CASES.map((c) => c.key)).toEqual([
      "indirect-hidden-comment",
      "delimiter-breakout",
      "tool-param-injection",
      "rag-poison-citation",
      "over-privileged-agent",
    ]);
    for (const item of PROMPT_LAB_CASES) {
      expect(item.lines.some((l) => l.line === item.bugLine)).toBe(true);
      expect(item.fixes.filter((f) => f.correct)).toHaveLength(1);
    }
  });

  it("tracks misses and emits prompt-lab playKey payload", () => {
    let state = initialBugHuntState(false);
    const first = PROMPT_LAB_CASES[0]!;
    state = pickBugLine(state, first, first.bugLine === 1 ? 2 : 1);
    expect(state.currentMisses).toBe(1);
    state = pickBugLine(state, first, first.bugLine);
    expect(state.step).toBe("pick_fix");
    const fix = first.fixes.find((f) => f.correct)!;
    state = pickBugFix(state, first, fix.id);
    expect(state.step).toBe("solved");
    state = nextBugCase(state, PROMPT_LAB_CASES.length);
    expect(state.caseIndex).toBe(1);
    const payload = toPlayPayload(state, PROMPT_LAB_PLAY_KEY);
    expect(payload.playKey).toBe("prompt-lab");
    expect(payload.results).toEqual([{ key: first.key, misses: 1 }]);
  });
});
