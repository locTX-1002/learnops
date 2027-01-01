import { BufferGeometry, Float32BufferAttribute } from "three";
import type { Section, Spoke } from "./types";

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smoothstep = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
export const signedPower = (v: number, exp: number) => Math.sign(v) * Math.abs(v) ** exp;

export function makeSpoke(angle: number, acrossExp = 0.5, riseExp = 0.72): Spoke {
  return {
    across: signedPower(Math.cos(angle), acrossExp),
    rise: signedPower(Math.sin(angle), riseExp),
  };
}

export function heightOnSection(sec: Section, spoke: Spoke): number {
  return sec.middle + (spoke.rise > 0 ? sec.top - sec.middle : sec.middle - sec.bottom) * spoke.rise;
}

export function widthOnSection(sec: Section, spoke: Spoke): number {
  const crown = sec.crownWidth ?? 1;
  const blend = spoke.rise > 0.35 ? 1 - (1 - crown) * clamp01((spoke.rise - 0.35) / 0.65) : 1;
  return sec.width * blend * spoke.across;
}

export interface PerimeterSampler {
  angleAt: (v: number) => number;
  spokeAt: (angle: number, section: Section) => Spoke;
  yToV: (y: number, side: "right" | "left") => number;
  perimeter: number;
}

/**
 * Tạo bảng ánh xạ v ∈ [0,1] chạy đều theo chu vi mặt cắt thân chuẩn:
 * v=0 đáy (-π/2) → v=0.25 hông phải (+X) → v=0.5 nóc (+π/2) → v=0.75 hông trái (-X) → v=1 đáy.
 */
export function createPerimeterSampler(
  sampleSection: Section,
  acrossExp = 0.5,
  riseExp = 0.72,
): PerimeterSampler {
  const count = 720;
  const lengths = new Float32Array(count + 1);
  const ys = new Float32Array(count + 1);
  let lastX = 0;
  let lastY = 0;

  for (let i = 0; i <= count; i++) {
    const angle = -Math.PI / 2 + (i / count) * 2 * Math.PI;
    const spoke = makeSpoke(angle, acrossExp, riseExp);
    const x = widthOnSection(sampleSection, spoke);
    const y = heightOnSection(sampleSection, spoke);
    ys[i] = y;
    if (i > 0) lengths[i] = lengths[i - 1]! + Math.hypot(x - lastX, y - lastY);
    lastX = x;
    lastY = y;
  }
  const perimeter = lengths[count]!;

  const angleAt = (v: number): number => {
    const wanted = clamp01(v) * perimeter;
    let lo = 0;
    let hi = count;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid]! <= wanted) lo = mid;
      else hi = mid;
    }
    const step = lengths[hi]! - lengths[lo]!;
    const frac = step > 0 ? (wanted - lengths[lo]!) / step : 0;
    return -Math.PI / 2 + ((lo + frac) / count) * 2 * Math.PI;
  };

  const spokeAt = (angle: number, section: Section): Spoke =>
    makeSpoke(angle, section.acrossExp ?? acrossExp, section.riseExp ?? riseExp);

  // Tìm v tương ứng độ cao y trên hông phải (0..0.5) hoặc hông trái (0.5..1).
  const yToV = (targetY: number, side: "right" | "left"): number => {
    const loIdx = side === "right" ? 0 : count >> 1;
    const hiIdx = side === "right" ? count >> 1 : count;
    let best = loIdx;
    let bestDiff = Infinity;
    for (let i = loIdx; i <= hiIdx; i++) {
      const diff = Math.abs(ys[i]! - targetY);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    return lengths[best]! / perimeter;
  };

  return { angleAt, spokeAt, yToV, perimeter };
}

export interface LoftOptions {
  sectionAt: (s: number) => Section;
  sampler: PerimeterSampler;
  rows: readonly number[];
  from: number;
  to: number;
  around: number;
  capFront?: boolean;
  capRear?: boolean;
  /** Bo mép nhẹ ở đầu toa nối (mét) để khi qua khúc cong hai toa không xuyên góc vào nhau. */
  bevelRear?: number;
  bevelFront?: number;
  /** Dịch trục Z theo (s, y, angle, spoke) để tạo mặt mũi nghiêng về sau & trán bo tròn liền khối. */
  zOffsetAt?: (s: number, y: number, angle: number, spoke: Spoke) => number;
}

/**
 * Dựng vỏ lofted có nắp phẳng tách riêng đỉnh (tránh gradient shading đen ở cạnh 90°).
 * Hướng tam giác chuẩn: (a, b, a+1, a+1, b, b+1) hướng pháp tuyến ra ngoài khi z = -s tăng dần.
 */
export function buildLoftedShell(opts: LoftOptions): BufferGeometry {
  const { sectionAt, sampler, rows, from, to, around, capFront = false, capRear = false } = opts;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const span = Math.max(1e-4, to - from);
  const ringAngles = Array.from({ length: around + 1 }, (_, j) => sampler.angleAt(j / around));

  const ringPoints = rows.map((s) => {
    const sec = sectionAt(s);
    let shrinkW = 1;
    let shrinkY = 1;
    if (opts.bevelFront && s < from + opts.bevelFront) {
      const u = clamp01((s - from) / opts.bevelFront);
      const arc = Math.sqrt(Math.max(0, 1 - (1 - u) ** 2));
      shrinkW *= 1 - (1 - arc) * 0.075;
      shrinkY *= 1 - (1 - arc) * 0.045;
    }
    if (opts.bevelRear && s > to - opts.bevelRear) {
      const t = 1 - clamp01((to - s) / opts.bevelRear);
      shrinkW *= 1 - t * t * 0.035;
    }
    return ringAngles.map((angle) => {
      const spoke = sampler.spokeAt(angle, sec);
      const x = widthOnSection(sec, spoke) * shrinkW;
      const y = sec.middle + (heightOnSection(sec, spoke) - sec.middle) * shrinkY;
      const dz = opts.zOffsetAt ? opts.zOffsetAt(s, y, angle, spoke) : 0;
      return [x, y, -s + dz] as const;
    });
  });

  rows.forEach((s, i) => {
    const u = (s - from) / span;
    const ring = ringPoints[i]!;
    for (let j = 0; j <= around; j++) {
      const p = ring[j]!;
      positions.push(p[0], p[1], p[2]);
      uvs.push(u, j / around);
      if (i === rows.length - 1 || j === around) continue;
      const a = i * (around + 1) + j;
      const b = a + around + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  });

  // Nắp phẳng đầu/đuôi dùng đỉnh mới để computeVertexNormals giữ cạnh sắc 90°.
  // Chọn UV trên vùng thân (u=0.5, v=0.25) thay vì váy gầm sáng để viền nối toa không bị lóe trắng.
  const addFlatCap = (ringIdx: number, facingFront: boolean) => {
    const ring = ringPoints[ringIdx]!;
    const centerS = rows[ringIdx]!;
    const sec = sectionAt(centerS);
    const baseIndex = positions.length / 3;
    // Chọn UV trên vùng sơn thân sạch (tránh bụi gầm nâu hoặc váy sáng).
    const capV = 0.38;
    const midY = (sec.top + sec.bottom) / 2;
    const capZ = -centerS + (opts.zOffsetAt ? opts.zOffsetAt(centerS, midY, 0, { across: 0, rise: 0 }) : 0);
    positions.push(0, midY, capZ);
    uvs.push(0.5, capV);
    for (let j = 0; j <= around; j++) {
      const p = ring[j]!;
      positions.push(p[0], p[1], p[2]);
      uvs.push(0.5, capV);
    }
    for (let j = 0; j < around; j++) {
      const a = baseIndex + 1 + j;
      const b = a + 1;
      if (facingFront) indices.push(baseIndex, a, b);
      else indices.push(baseIndex, b, a);
    }
  };

  if (capFront) addFlatCap(0, true);
  if (capRear) addFlatCap(rows.length - 1, false);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Tạo danh sách các lát cắt s dày hơn ở đầu mũi cong. */
export function noseRows(length: number, count: number, power = 1.65): number[] {
  return Array.from({ length: count + 1 }, (_, i) => length * (i / count) ** power);
}
