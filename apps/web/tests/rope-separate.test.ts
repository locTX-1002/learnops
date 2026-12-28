import { expect, it } from "vitest";
import { POINTS, Pose, separate, smoothPath } from "@/features/ropes/rope-math";

/** Cách tính thẳng, so mọi cặp điểm: chậm nhưng dễ thấy là đúng. */
function separateEveryPair(poses: Pose[], distance: number, passes: number) {
  const points = poses.flatMap((pose, rope) => Array.from({ length: POINTS }, (_, i) => ({ p: pose.position, i, rope })));
  for (let pass = 0; pass < passes; pass++) {
    points.forEach((a, ai) => {
      for (let bi = ai + 1; bi < points.length; bi++) {
        const b = points[bi]!;
        if (a.rope === b.rope && b.i - a.i < 9) continue;
        const [i, j] = [a.i * 3, b.i * 3];
        const dx = a.p[i]! - b.p[j]!;
        const dy = a.p[i + 1]! - b.p[j + 1]!;
        const dz = a.p[i + 2]! - b.p[j + 2]!;
        const squared = dx * dx + dy * dy + dz * dz;
        if (Math.abs(dx) > distance || Math.abs(dy) > distance || squared >= distance * distance) continue;
        const length = Math.sqrt(squared) || 1;
        const push = ((distance - length) / length) * 0.3;
        const pushZ = (dz || 0.5) * push * 1.6;
        a.p[i]! += dx * push;
        a.p[i + 1]! += dy * push;
        a.p[i + 2]! += pushZ;
        b.p[j]! -= dx * push;
        b.p[j + 1]! -= dy * push;
        b.p[j + 2]! -= pushZ;
      }
    });
    poses.forEach((pose) => smoothPath(pose.position, 1));
  }
}

const tangle = () =>
  [0, 1, 2, 3].map((rope) => {
    const pose = new Pose();
    for (let i = 0; i < POINTS; i++) {
      const g = (i / (POINTS - 1)) * Math.PI * 2;
      pose.set(i, 220 * Math.sin((1 + (rope % 2)) * g + rope), 200 * Math.cos((2 + rope) * g), 120 * Math.sin(3 * g + rope));
    }
    return pose;
  });

it("bỏ qua khúc dây ở xa mà vẫn ra đúng kết quả của cách so mọi cặp", () => {
  const [fast, slow, before] = [tangle(), tangle(), tangle()];
  separate(fast, 45, 8);
  separateEveryPair(slow, 45, 8);
  expect(slow[0]!.position).not.toEqual(before[0]!.position);
  fast.forEach((pose, rope) => expect(pose.position).toEqual(slow[rope]!.position));
});
