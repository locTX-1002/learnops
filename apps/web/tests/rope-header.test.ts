import { expect, it } from "vitest";
import type { RopeEngine } from "@/features/ropes/rope-engine";
import { POINTS, Pose } from "@/features/ropes/rope-math";
import { HEADER_HEIGHT, LIGHT, readLeftToRight, RopeScenes } from "@/features/ropes/rope-scenes";

const engineOf = (width: number, height: number) =>
  ({ width, height, canvasHeight: height, worldX: (x: number) => x - width / 2, worldY: (y: number) => height / 2 - y }) as RopeEngine;

it.each([
  [900, 700],
  [1366, 768],
  [1711, 950],
  [2560, 1300],
])("cuộn dây trang giới thiệu ở %ix%i không chạm thanh đầu trang, kể cả lúc đung đưa", (width, height) => {
  const scenes = new RopeScenes(engineOf(width, height));
  const pose = new Pose();
  for (let time = 0; time < 60; time += 4) {
    const motion = { time, intro: 1, scroll: 0, spin: 0, tangle: 0, shake: 0, strength: 0, gap: 0.2, still: false };
    const frame = scenes.frame({ scene: "landing" } as Parameters<RopeScenes["frame"]>[0], motion, LIGHT);
    for (let rope = 0; rope < 4; rope++) {
      frame.pose(pose, rope);
      for (let i = 0; i < POINTS; i++) {
        const top = height / 2 - pose.position[i * 3 + 1]! - pose.radius[i]!;
        expect(top).toBeGreaterThan(HEADER_HEIGHT);
      }
    }
  }
});

it("sợi đi từ phải sang trái được đảo đầu, sợi đi xuôi giữ nguyên", () => {
  const line = (step: number) => {
    const pose = new Pose();
    for (let i = 0; i < POINTS; i++) pose.set(i, i * step, i, 5);
    return pose;
  };
  const [backward, forward] = [line(-2), line(2)];
  readLeftToRight(backward);
  readLeftToRight(forward);
  expect(Array.from(backward.position.slice(0, 3))).toEqual([-2 * (POINTS - 1), POINTS - 1, 5]);
  expect(forward.position).toEqual(line(2).position);
});
