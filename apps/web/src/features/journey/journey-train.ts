import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";

const NOSE = 6.2;
const CAR = 24;
const SCALE = 0.27;
const CARS = 4;
const AROUND = 48;

export interface TrainColors {
  body: string;
  roof: string;
  skirt: string;
  line: string;
}

export interface TrainCar {
  group: Group;
  length: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const signedPower = (value: number, exponent: number) => Math.sign(value) * Math.abs(value) ** exponent;

/** Mặt cắt thân tàu ở cách mũi `s` mét, góc `angle` quanh thân. */
function hull(s: number, angle: number): [number, number] {
  const width = 1.65 * (1 - (1 - clamp(s / 4.6)) ** 2.7) ** 0.44;
  const top = 1.22 + 2.43 * (1 - (1 - clamp(s / 5.6)) ** 1.75) ** 0.78;
  const bottom = 1.22 - 0.72 * (1 - (1 - clamp(s / 1.1)) ** 2) ** 0.5;
  const rise = clamp(s / 4);
  const middle = Math.min(top, 1.22 + 0.53 * rise * rise * (3 - 2 * rise));
  const up = Math.sin(angle);
  return [width * signedPower(Math.cos(angle), 0.5), middle + (up > 0 ? top - middle : middle - bottom) * signedPower(up, 0.72)];
}

const angleAt = (v: number) => -Math.PI / 2 + v * 2 * Math.PI;

function colorAt(s: number, x: number, y: number, isNose: boolean, colors: TrainColors): string {
  const belt = 1.02 + 0.4 * clamp(s / 5);
  if (isNose && s > 0.3 && s < 4.1 && y > 1.75 && Math.abs(x) < 1.05) return "#0c1418";
  if (y > 3.2) return colors.roof;
  if (y > 1.95 && y < 2.72 && (isNose ? s > 4.6 : (s - NOSE) % 2.2 > 0.5)) return "#2c2a26";
  if (y < belt) return colors.skirt;
  return y < belt + 0.2 ? colors.line : colors.body;
}

function paint(from: number, to: number, isNose: boolean, colors: TrainColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  for (let row = 0; row < 256; row++) {
    for (let column = 0; column < 256; column++) {
      const s = from + ((to - from) * column) / 255;
      const [x, y] = hull(s, angleAt(1 - row / 255));
      context.fillStyle = colorAt(s, x, y, isNose, colors);
      context.fillRect(column, row, 1, 1);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function shell(from: number, to: number, steps: number, material: MeshStandardMaterial): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const s = Math.max(1e-4, from + (to - from) * u);
    for (let j = 0; j <= AROUND; j++) {
      const [x, y] = hull(s, angleAt(j / AROUND));
      positions.push(x, y, -s);
      uvs.push(u, j / AROUND);
      if (i === steps || j === AROUND) continue;
      const a = i * (AROUND + 1) + j;
      const b = a + AROUND + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}

/** Đầu tàu và ba toa. Gốc tọa độ nằm giữa từng toa để toa bám theo đường cong. */
export function buildTrain(colors: TrainColors): TrainCar[] {
  const skin = (from: number, to: number, isNose: boolean) =>
    new MeshStandardMaterial({ map: paint(from, to, isNose, colors), roughness: 0.35, metalness: 0.1 });
  const noseSkin = skin(0, NOSE, true);
  const bodySkin = skin(NOSE, CAR, false);
  return Array.from({ length: CARS }, (_, index) => {
    const group = new Group();
    const start = index === 0 ? 0 : NOSE;
    if (index === 0) group.add(shell(0, NOSE, 40, noseSkin));
    group.add(shell(NOSE, CAR, 2, bodySkin));
    for (const part of group.children) part.position.z = (start + CAR) / 2;
    group.scale.setScalar(SCALE);
    return { group, length: (CAR - start) * SCALE };
  });
}
