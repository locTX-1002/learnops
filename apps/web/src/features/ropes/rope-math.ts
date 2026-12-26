export const POINTS = 260;

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
export const segment = (value: number, start: number, end: number) =>
  smooth(clamp((value - start) / (end - start)));

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Hình dáng của một sợi: đường tâm, bán kính và màu tại từng điểm. */
export class Pose {
  readonly position = new Float32Array(POINTS * 3);
  readonly radius = new Float32Array(POINTS);
  readonly color = new Float32Array(POINTS * 3);

  set(i: number, x: number, y: number, z = 0) {
    this.position[i * 3] = x;
    this.position[i * 3 + 1] = y;
    this.position[i * 3 + 2] = z;
  }

  paint(color: Rgb) {
    for (let i = 0; i < POINTS; i++) {
      this.color[i * 3] = color.r;
      this.color[i * 3 + 1] = color.g;
      this.color[i * 3 + 2] = color.b;
    }
  }

  copy(other: Pose) {
    this.position.set(other.position);
    this.radius.set(other.radius);
    this.color.set(other.color);
  }
}

/** Làm mượt đường gấp khúc, giữ nguyên hai đầu. */
export function smoothPath(path: Float32Array, passes: number) {
  for (let pass = 0; pass < passes; pass++) {
    for (let axis = 0; axis < 3; axis++) {
      let previous = path[axis]!;
      for (let i = 1; i < POINTS - 1; i++) {
        const j = i * 3 + axis;
        const current = path[j]!;
        path[j] = (previous + current * 2 + path[j + 3]!) / 4;
        previous = current;
      }
    }
  }
}

/** Đẩy các đoạn dây đang xuyên vào nhau ra xa, để cuộn rối có trên có dưới thật. */
export function separate(poses: Pose[], distance: number, passes: number) {
  const total = poses.length * POINTS;
  const neighbours = 9;
  for (let pass = 0; pass < passes; pass++) {
    for (let a = 0; a < total; a++) {
      const ropeA = Math.floor(a / POINTS);
      const A = poses[ropeA]!.position;
      const i = (a % POINTS) * 3;
      for (let b = a + 1; b < total; b++) {
        const ropeB = Math.floor(b / POINTS);
        if (ropeA === ropeB && b - a < neighbours) continue;
        const B = poses[ropeB]!.position;
        const j = (b % POINTS) * 3;
        const dx = A[i]! - B[j]!;
        if (dx > distance || dx < -distance) continue;
        const dy = A[i + 1]! - B[j + 1]!;
        if (dy > distance || dy < -distance) continue;
        const dz = A[i + 2]! - B[j + 2]!;
        const squared = dx * dx + dy * dy + dz * dz;
        if (squared >= distance * distance) continue;
        const length = Math.sqrt(squared) || 1;
        const push = ((distance - length) / length) * 0.3;
        const pushZ = (dz || 0.5) * push * 1.6;
        A[i]! += dx * push;
        A[i + 1]! += dy * push;
        A[i + 2]! += pushZ;
        B[j]! -= dx * push;
        B[j + 1]! -= dy * push;
        B[j + 2]! -= pushZ;
      }
    }
    poses.forEach((pose) => smoothPath(pose.position, 1));
  }
}

/** Xoay một điểm quanh trục đứng rồi ngả về sau, dùng cho mặt bàn nghiêng. */
export function tilt(x: number, y: number, z: number, pitch: number, turn: number) {
  const a = x * Math.cos(turn) - y * Math.sin(turn);
  const b = x * Math.sin(turn) + y * Math.cos(turn);
  return [
    a,
    b * Math.cos(pitch) - z * Math.sin(pitch),
    b * Math.sin(pitch) + z * Math.cos(pitch),
  ] as const;
}
