import { BufferGeometry, Color, Float32BufferAttribute, Mesh, type CatmullRomCurve3, type Material, type Scene } from "three";
import { MeshBuilder } from "./journey-mesh";
import { inkOutline } from "./toon";

const TIE_GAP = 0.62;
const STEPS_PER_UNIT = 1.4;

type Edge = readonly [side: number, height: number];
const BALLAST: readonly Edge[] = [[-1.75, -0.14], [-1.2, 0.02], [1.2, 0.02], [1.75, -0.14]];
const railAt = (side: number): Edge[] => [[side - 0.06, 0.06], [side - 0.05, 0.19], [side + 0.05, 0.19], [side + 0.06, 0.06]];

/** Kéo một mặt cắt chạy dọc đường ray. `speckle` làm sỏi đá đậm nhạt khác nhau. */
function ribbon(curve: CatmullRomCurve3, profile: readonly Edge[], color: string, speckle = 0): BufferGeometry {
  const steps = Math.round(curve.getLength() * STEPS_PER_UNIT);
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const [at, along] = [curve.getPointAt(i / steps), curve.getTangentAt(i / steps)];
    return profile.map(([side, y]) => [at.x - along.z * side, y, at.z + along.x * side] as const);
  });
  const positions: number[] = [];
  const colors: number[] = [];
  const base = new Color(color);
  for (let i = 0; i < steps; i++) {
    for (let edge = 0; edge < profile.length - 1; edge++) {
      const [a, b, c, d] = [rows[i]![edge]!, rows[i]![edge + 1]!, rows[i + 1]![edge]!, rows[i + 1]![edge + 1]!];
      positions.push(...a, ...b, ...c, ...b, ...d, ...c);
      const tone = 1 - speckle * (((i * 7 + edge * 13) * 37) % 10) * 0.1;
      for (let corner = 0; corner < 6; corner++) colors.push(base.r * tone, base.g * tone, base.b * tone);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Nền đá dăm, tà vẹt gỗ và hai thanh ray liền mạch. */
export function addTrackBed(scene: Scene, curve: CatmullRomCurve3, material: Material) {
  const bed = new Mesh(ribbon(curve, BALLAST, "#a89f90", 0.16), material);
  bed.receiveShadow = true;
  scene.add(bed);
  for (const side of [-0.42, 0.42]) {
    const rail = new Mesh(ribbon(curve, railAt(side), "#d5dadb"), material);
    rail.receiveShadow = true;
    scene.add(rail);
  }
  const ties = new MeshBuilder();
  const count = Math.floor(curve.getLength() / TIE_GAP);
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const [at, along] = [curve.getPointAt(u), curve.getTangentAt(u)];
    ties.box([0.26, 0.09, 1.6], i % 3 ? "#6f5a48" : "#7d6754", [at.x, 0.045, at.z], [0, -Math.atan2(along.z, along.x), 0]);
  }
  const wood = ties.build(material);
  wood.castShadow = false;
  scene.add(wood);
}

/** Ụ chặn sơn sọc ở cuối đường ray, để đường có điểm dừng. */
export function addBufferStop(scene: Scene, curve: CatmullRomCurve3, material: Material) {
  const mesh = new MeshBuilder();
  mesh.block([2.7, 0.5, 0.9], "#8d8a92", [0, 0.2, 0.3]);
  for (const side of [-0.62, 0.62]) mesh.box([0.16, 1.1, 0.16], "#33474f", [side, 0.7, 0]).box([0.12, 1.15, 0.12], "#33474f", [side, 0.6, 0.42], [-0.7, 0, 0]);
  for (let i = 0; i < 5; i++) mesh.box([0.44, 0.34, 0.16], i % 2 ? "#fbf3e4" : "#c8190f", [-0.88 + i * 0.44, 1.08, -0.1]);
  const stop = mesh.build(material);
  const [end, along] = [curve.getPointAt(1), curve.getTangentAt(1)];
  stop.position.set(end.x, 0, end.z);
  stop.rotation.y = Math.atan2(along.x, along.z);
  stop.add(inkOutline(stop.geometry));
  scene.add(stop);
}
