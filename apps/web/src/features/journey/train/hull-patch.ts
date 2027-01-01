import { BufferGeometry, Float32BufferAttribute } from "three";
import { clamp01, heightOnSection, widthOnSection, type PerimeterSampler } from "./hull";
import type { Section } from "./types";

export interface ConformalPatchOptions {
  sectionAt: (s: number) => Section;
  sampler: PerimeterSampler;
  s0: number;
  s1: number;
  vCenter: number;
  vHalfAt: (u: number) => number;
  sSegs: number;
  vSegs: number;
  offset?: number;
}

/**
 * Dựng mảng kính/đèn ôm sát bề mặt cong của mũi tàu theo tọa độ (s, v),
 * đẩy ra ngoài theo pháp tuyến hữu hạn một đoạn nhỏ `offset` để không nhấp nháy z-fighting.
 */
export function buildConformalPatch(opts: ConformalPatchOptions): BufferGeometry {
  const { sectionAt, sampler, s0, s1, vCenter, vHalfAt, sSegs, vSegs, offset = 0.009 } = opts;
  const evalSurf = (s: number, v: number): [number, number, number] => {
    const sec = sectionAt(s);
    const spoke = sampler.spokeAt(sampler.angleAt(clamp01(v)), sec);
    return [widthOnSection(sec, spoke), heightOnSection(sec, spoke), -s];
  };
  const evalOffset = (s: number, v: number): [number, number, number] => {
    const p = evalSurf(s, v);
    const ds = Math.max(0.01, (s1 - s0) * 0.01);
    const dv = 0.002;
    const ps = evalSurf(s + ds, v);
    const pv = evalSurf(s, Math.min(1, v + dv));
    const tsx = ps[0] - p[0], tsy = ps[1] - p[1], tsz = ps[2] - p[2];
    const tvx = pv[0] - p[0], tvy = pv[1] - p[1], tvz = pv[2] - p[2];
    let nx = tsy * tvz - tsz * tvy;
    let ny = tsz * tvx - tsx * tvz;
    let nz = tsx * tvy - tsy * tvx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    return [p[0] + nx * offset, p[1] + ny * offset, p[2] + nz * offset];
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = vSegs + 1;
  for (let i = 0; i <= sSegs; i++) {
    const u = i / sSegs;
    const s = s0 + (s1 - s0) * u;
    const vh = Math.max(0.0005, vHalfAt(u));
    for (let j = 0; j <= vSegs; j++) {
      const w = j / vSegs;
      const v = vCenter + (w * 2 - 1) * vh;
      const p = evalOffset(s, v);
      positions.push(p[0], p[1], p[2]);
      uvs.push(u, w);
      if (i < sSegs && j < vSegs) {
        const a = i * stride + j;
        const b = a + stride;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
