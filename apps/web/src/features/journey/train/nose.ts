import { BufferGeometry, Float32BufferAttribute } from "three";
import { heightOnSection, widthOnSection, type PerimeterSampler } from "./hull";
import type { Section } from "./types";

export interface NoseShape {
  section: Section;
  sampler: PerimeterSampler;
  /** Vị trí mép nối với thân, tính từ chóp mũi. */
  start: number;
  /** Mặt trước nghiêng về sau theo độ cao. */
  lean: (y: number) => number;
  /** Phần giữa phẳng bao nhiêu trước khi cong về mép (0..1). */
  flat: number;
  around: number;
  rings: number;
}

/** Độ nhô của mặt mũi tại điểm (x, y), tính theo trục z của thân. */
export function noseDepth(shape: NoseShape, t: number, x: number, y: number): number {
  const edge = Math.max(0, (t - shape.flat) / (1 - shape.flat));
  return -shape.start * (1 - Math.sqrt(Math.max(0, 1 - edge ** 2.4))) - 0.045 * x * x + shape.lean(y);
}

/**
 * Mặt mũi cong liền khối: từ tâm phẳng nhẹ rồi bo dần về mép thân, không có nắp phẳng và góc gãy.
 * UV trải thẳng theo mặt trước (x sang phải, y lên trên) để sơn kính, dải màu và khe nắp như nhìn chính diện.
 */
export function buildNose(shape: NoseShape): BufferGeometry {
  const { section, sampler, around, rings } = shape;
  const middle = (section.top + section.bottom) / 2;
  const edge = Array.from({ length: around }, (_, j) => {
    const spoke = sampler.spokeAt(sampler.angleAt(j / around), section);
    return [widthOnSection(section, spoke), heightOnSection(section, spoke)] as const;
  });
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const put = (t: number, x: number, y: number) => {
    positions.push(x, y, noseDepth(shape, t, x, y));
    uvs.push(0.5 + x / (section.width * 2), (y - section.bottom) / (section.top - section.bottom));
  };
  // Một đỉnh tâm duy nhất và vòng khép kín: đỉnh trùng nhau làm hướng sáng ở giữa kính bị hỏng.
  put(0, 0, middle);
  for (let i = 1; i <= rings; i++) {
    // Vòng ngoài dày hơn vì chỗ đó cong nhiều nhất.
    const t = 1 - (1 - i / rings) ** 1.7;
    const row = 1 + (i - 1) * around;
    edge.forEach(([ex, ey], j) => {
      put(t, ex * t, middle + (ey - middle) * t);
      const next = (j + 1) % around;
      if (i === 1) indices.push(0, row + j, row + next);
      else indices.push(row - around + j, row + j, row - around + next, row - around + next, row + j, row + next);
    });
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Tỉ lệ từ tâm (0) tới mép (1) của một điểm trên mặt trước, để đặt đèn và cần gạt đúng bề mặt. */
export function noseSpread({ section, sampler }: NoseShape, x: number, y: number): number {
  const middle = (section.top + section.bottom) / 2;
  let best = 0;
  let nearest = Infinity;
  const want = Math.atan2(y - middle, x);
  for (let j = 0; j < 360; j++) {
    const spoke = sampler.spokeAt(sampler.angleAt(j / 360), section);
    const [ex, ey] = [widthOnSection(section, spoke), heightOnSection(section, spoke) - middle];
    const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(ey, ex) - want), Math.cos(Math.atan2(ey, ex) - want)));
    if (turn < nearest) [nearest, best] = [turn, Math.hypot(x, y - middle) / Math.hypot(ex, ey)];
  }
  return Math.min(1, best);
}
