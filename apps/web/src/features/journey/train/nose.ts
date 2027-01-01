import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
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
  const edge = Array.from({ length: around + 1 }, (_, j) => {
    const spoke = sampler.spokeAt(sampler.angleAt(j / around), section);
    return [widthOnSection(section, spoke), heightOnSection(section, spoke)] as const;
  });
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    // Vòng ngoài dày hơn vì chỗ đó cong nhiều nhất.
    const t = 1 - (1 - i / rings) ** 1.7;
    edge.forEach(([ex, ey], j) => {
      const x = ex * t;
      const y = middle + (ey - middle) * t;
      positions.push(x, y, noseDepth(shape, t, x, y));
      uvs.push(0.5 + x / (section.width * 2), (y - section.bottom) / (section.top - section.bottom));
      if (i === rings || j === around) return;
      const a = i * (around + 1) + j;
      const b = a + around + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    });
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  smoothSeams(geo, around, rings);
  return geo;
}

/** Tâm mũi là nhiều đỉnh chụm một chỗ, mép đầu và mép cuối mỗi vòng cũng trùng nhau: gộp hướng sáng để không lộ vết. */
function smoothSeams(geo: BufferGeometry, around: number, rings: number): void {
  const normals = geo.getAttribute("normal");
  const row = around + 1;
  const sum = new Vector3();
  const one = new Vector3();
  for (let i = 1; i <= rings; i++) {
    sum.fromBufferAttribute(normals, i * row).add(one.fromBufferAttribute(normals, i * row + around)).normalize();
    for (const at of [i * row, i * row + around]) normals.setXYZ(at, sum.x, sum.y, sum.z);
  }
  sum.set(0, 0, 0);
  for (let j = 0; j < around; j++) sum.add(one.fromBufferAttribute(normals, 2 * row + j));
  sum.normalize();
  for (let j = 0; j <= around; j++) {
    normals.setXYZ(j, sum.x, sum.y, sum.z);
    one.fromBufferAttribute(normals, 2 * row + j).add(sum).normalize();
    normals.setXYZ(row + j, one.x, one.y, one.z);
  }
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
