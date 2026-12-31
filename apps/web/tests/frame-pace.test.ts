import { describe, expect, it } from "vitest";
import { createFramePace } from "@/features/shell/frame-pace";

describe("frame pace", () => {
  it("keeps full quality and never rests on a fast machine", () => {
    const pace = createFramePace();
    for (let i = 0; i < 100; i++) expect(pace.measure(16)).toBe(false);
    expect([pace.sharpness, pace.rest]).toEqual([1, 0]);
  });

  it("ignores a few slow frames while the scene warms up", () => {
    const pace = createFramePace();
    for (const ms of [300, 200, 90, 16, 80, 80, 80, 16]) expect(pace.measure(ms)).toBe(false);
    expect([pace.sharpness, pace.rest]).toEqual([1, 0]);
  });

  it("lowers sharpness step by step and leaves time for clicks when frames stay slow", () => {
    const pace = createFramePace();
    const changes = Array.from({ length: 12 }, () => pace.measure(120));
    expect(changes.filter(Boolean)).toHaveLength(2);
    expect(pace.sharpness).toBe(0.4);
    expect(pace.rest).toBe(120);
    pace.measure(5_000);
    expect(pace.rest).toBe(160);
  });
});
