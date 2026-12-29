import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { MeshBuilder } from "./journey-mesh";

const NOSE = 6.2;
const CAR = 24;
/** Tàu trên bản đồ hành trình nhỏ hơn tàu ở sân ga (tỉ lệ 1). */
const MAP_SCALE = 0.27;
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

/** Từng vùng sơn trên vỏ tàu. Thứ tự khớp với `zoneColors`. */
enum Zone {
  Glass,
  Roof,
  Window,
  Skirt,
  Line,
  Body,
}

const zoneColors = ({ roof, skirt, line, body }: TrainColors) => ["#0c1418", roof, "#2c2a26", skirt, line, body];

function zoneAt(s: number, x: number, y: number, isNose: boolean): Zone {
  const belt = 1.02 + 0.4 * clamp(s / 5);
  if (isNose && s > 0.3 && s < 4.1 && y > 1.75 && Math.abs(x) < 1.05) return Zone.Glass;
  if (y > 3.2) return Zone.Roof;
  if (y > 1.95 && y < 2.72 && (isNose ? s > 4.6 : (s - NOSE) % 2.2 > 0.5)) return Zone.Window;
  if (y < belt) return Zone.Skirt;
  return y < belt + 0.2 ? Zone.Line : Zone.Body;
}

/** Vùng sơn giống nhau ở mọi tàu, nên chỉ tính một lần rồi tô màu từng tàu. */
const zoneMaps = new Map<string, Uint8Array>();
function zoneMap(from: number, to: number, isNose: boolean, size: number): Uint8Array {
  const key = `${from}-${to}-${size}`;
  const known = zoneMaps.get(key);
  if (known) return known;
  const zones = new Uint8Array(size * size);
  for (let i = 0; i < zones.length; i++) {
    const s = from + ((to - from) * (i % size)) / (size - 1);
    const [x, y] = hull(s, angleAt(1 - Math.floor(i / size) / (size - 1)));
    zones[i] = zoneAt(s, x, y, isNose);
  }
  zoneMaps.set(key, zones);
  return zones;
}

function paint(from: number, to: number, isNose: boolean, colors: TrainColors, size: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(size, size);
  const palette = zoneColors(colors).map((hex) => parseInt(hex.slice(1), 16));
  zoneMap(from, to, isNose, size).forEach((zone, i) => {
    const color = palette[zone]!;
    image.data.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);
  });
  context.putImageData(image, 0, 0);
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

/** Gầm, bốn bánh mỗi cụm và khớp nối giữa hai toa. */
function chassis(length: number, hasGangway: boolean): Mesh {
  const mesh = new MeshBuilder();
  for (const end of [-1, 1]) {
    const z = end * (length / 2 - 3.2);
    mesh.box([2.5, 0.5, 3.4], "#23282a", [0, 0.62, z]);
    for (const x of [-1.1, 1.1]) for (const dz of [-1, 1]) mesh.tube(0.5, 0.5, 0.18, "#8d979a", [x, 0.42, z + dz], [0, 0, Math.PI / 2]);
  }
  mesh.box([2.1, 0.45, length * 0.34], "#3a4245", [0, 0.6, 0]);
  if (hasGangway) mesh.block([2.3, 2.3, 0.9], "#23282a", [0, 2, -length / 2 - 0.2]);
  return mesh.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
}

/** Toa sàn chở hàng, gốc tọa độ ở giữa toa. */
function flatbed(color: string): Mesh {
  const length = CAR - NOSE;
  const mesh = new MeshBuilder();
  mesh.box([3.3, 0.7, length], color, [0, 1.1, 0]).box([2.4, 0.5, length * 0.8], "#2c2a26", [0, 0.6, 0]);
  for (const end of [-1, 1]) mesh.box([3.3, 1.3, 0.35], color, [0, 1.8, end * (length / 2 - 0.2)]);
  return mesh.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
}

/** Toa chở hàng đứng ngay sau đầu tàu, gần sân ga nhất. */
export const CARGO_CAR = 1;

/** Đầu tàu và ba toa. Gốc tọa độ nằm giữa từng toa để toa bám theo đường cong. */
export function buildTrain(colors: TrainColors, scale = MAP_SCALE, textureSize = 256, hasFlatbed = false): TrainCar[] {
  const skin = (from: number, to: number, isNose: boolean) =>
    new MeshStandardMaterial({ map: paint(from, to, isNose, colors, textureSize), roughness: 0.35, metalness: 0.1 });
  const noseSkin = skin(0, NOSE, true);
  const bodySkin = skin(NOSE, CAR, false);
  return Array.from({ length: CARS }, (_, index) => {
    const group = new Group();
    const start = index === 0 ? 0 : NOSE;
    if (hasFlatbed && index === CARGO_CAR) {
      group.add(flatbed(colors.body));
      group.scale.setScalar(scale);
      return { group, length: (CAR - start) * scale };
    }
    if (index === 0) group.add(shell(0, NOSE, 40, noseSkin));
    group.add(shell(NOSE, CAR, 2, bodySkin));
    for (const part of group.children) part.position.z = (start + CAR) / 2;
    group.add(chassis(CAR - start, index < CARS - 1));
    group.scale.setScalar(scale);
    return { group, length: (CAR - start) * scale };
  });
}
