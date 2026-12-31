import {
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Group,
  LinearFilter,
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
const AROUND = 64;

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
const smooth = (value: number) => value * value * (3 - 2 * value);
const signedPower = (value: number, exponent: number) => Math.sign(value) * Math.abs(value) ** exponent;

interface Section {
  width: number;
  top: number;
  middle: number;
  bottom: number;
}

/** Mặt cắt thân tàu ở cách mũi `s` mét. */
function sectionAt(s: number): Section {
  const top = 1.22 + 2.43 * (1 - (1 - clamp(s / 5.6)) ** 1.75) ** 0.78;
  return {
    width: 1.65 * (1 - (1 - clamp(s / 4.6)) ** 2.7) ** 0.44,
    top,
    middle: Math.min(top, 1.22 + 0.53 * smooth(clamp(s / 4))),
    bottom: 1.22 - 0.72 * (1 - (1 - clamp(s / 1.1)) ** 2) ** 0.5,
  };
}

/** Một hướng quanh thân, tính sẵn phần không đổi theo chiều dài tàu. */
interface Spoke {
  across: number;
  rise: number;
}

const spokeAt = (angle: number): Spoke => ({
  across: signedPower(Math.cos(angle), 0.5),
  rise: signedPower(Math.sin(angle), 0.72),
});

const heightOf = ({ top, middle, bottom }: Section, { rise }: Spoke) => middle + (rise > 0 ? top - middle : middle - bottom) * rise;

/** Góc quanh thân chia đều theo độ dài vỏ, để hình sơn không bị kéo giãn ở hông tàu. */
const angles = (() => {
  const count = 4_000;
  const body = sectionAt(12);
  const lengths = [0];
  let last: [number, number] | undefined;
  for (let i = 0; i <= count; i++) {
    const spoke = spokeAt(-Math.PI / 2 + (i / count) * 2 * Math.PI);
    const point: [number, number] = [body.width * spoke.across, heightOf(body, spoke)];
    if (last) lengths.push(lengths[i - 1]! + Math.hypot(point[0] - last[0], point[1] - last[1]));
    last = point;
  }
  return { count, lengths };
})();

function angleAt(v: number): number {
  const { count, lengths } = angles;
  const wanted = clamp(v) * lengths[count]!;
  let low = 0;
  let high = count;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lengths[middle]! <= wanted) low = middle;
    else high = middle;
  }
  const step = lengths[high]! - lengths[low]!;
  return -Math.PI / 2 + ((low + (step > 0 ? (wanted - lengths[low]!) / step : 0)) / count) * 2 * Math.PI;
}

/** Từng vùng sơn trên vỏ tàu. Thứ tự khớp với `FINISH` và `zoneColors`. */
enum Zone {
  Glass,
  Roof,
  Window,
  Skirt,
  Line,
  Body,
  Rubber,
  Seam,
  Lamp,
}

/** Độ nhám và độ kim loại của từng vùng, thang 0 đến 255. */
const FINISH: readonly (readonly [number, number])[] = [
  [18, 40],
  [120, 40],
  [22, 60],
  [96, 30],
  [70, 40],
  [62, 20],
  [170, 0],
  [190, 0],
  [40, 0],
];

const shade = (hex: string, factor: number) => [1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * factor));
const zoneColors = ({ roof, skirt, line, body }: TrainColors) => [
  shade("#0b1216", 1),
  shade(roof, 1),
  shade("#1d2326", 1),
  shade(skirt, 1),
  shade(line, 1),
  shade(body, 1),
  shade("#0b0c0d", 1),
  shade(body, 0.42),
  shade("#fff2d6", 1),
];

/** Khoảng cách tới mép ô chữ nhật bo góc; số âm là nằm trong. */
function toBox(x: number, y: number, halfX: number, halfY: number, radius: number): number {
  const dx = Math.abs(x) - halfX + radius;
  const dy = Math.abs(y) - halfY + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

const WINDOW_GAP = 1.62;
const FIRST_WINDOW = 9.75;
const LAST_WINDOW = FIRST_WINDOW + WINDOW_GAP * 8;

/** Cùng bản vẽ với tàu trong ảnh sân ga: kính lái ôm mũi, cửa lên tàu, hàng cửa sổ và dải viền uốn theo mũi. */
function zoneAt(s: number, x: number, y: number): Zone {
  const across = Math.abs(x);
  if (y > 1.6 && s < 4.2) {
    const half = 0.8 + 0.24 * clamp((s - 0.8) / 2.6);
    const glass = toBox(across / half, s - 2.25, 1, 1.5, 0.36) * 0.9;
    if (glass < 0) return Zone.Glass;
    if (glass < 0.06) return Zone.Rubber;
  }
  if (y < 1.6 && s < 1.8) {
    const lamp = toBox(s - 1.02, y - 1.4, 0.5, 0.115, 0.1);
    if (lamp < 0) return toBox(s - 1.02, y - 1.42, 0.4, 0.045, 0.03) < 0 ? Zone.Lamp : Zone.Glass;
    if (lamp < 0.03) return Zone.Rubber;
  }
  if (across > 1) {
    const nearest = Math.min(LAST_WINDOW, Math.max(FIRST_WINDOW, FIRST_WINDOW + Math.round((s - FIRST_WINDOW) / WINDOW_GAP) * WINDOW_GAP));
    const pane = Math.min(
      toBox(s - nearest, y - 2.32, 0.66, 0.4, 0.14),
      toBox(s - 5.55, y - 2.32, 0.52, 0.33, 0.13),
      toBox(s - 7.55, y - 2.32, 0.27, 0.42, 0.11),
    );
    if (pane < 0) return Zone.Window;
    if (pane < 0.05) return Zone.Rubber;
    if (Math.abs(toBox(s - 7.55, y - 1.93, 0.5, 1.13, 0.12)) < 0.022) return Zone.Seam;
  }
  if (y > 3.18 + 0.1 * clamp((6 - s) / 3)) return Zone.Roof;
  const belt = 1.02 + 0.4 * smooth(clamp(s / 6.5));
  if (y < belt) return Zone.Skirt;
  return y < belt + 0.17 || Math.abs(y - belt - 0.245) < 0.022 ? Zone.Line : Zone.Body;
}

/** Mỗi điểm ảnh lấy 2 x 2 mẫu để viền sơn mịn, không răng cưa. */
const SAMPLES = 2;

/** Vùng sơn giống nhau ở mọi tàu, nên chỉ tính một lần rồi tô màu từng tàu. */
const zoneMaps = new Map<string, Uint8Array>();
function zoneMap(from: number, to: number, wide: number, high: number): Uint8Array {
  const key = `${from}-${to}-${wide}`;
  const known = zoneMaps.get(key);
  if (known) return known;
  const columns = wide * SAMPLES;
  const rows = high * SAMPLES;
  const zones = new Uint8Array(columns * rows);
  const spokes = Array.from({ length: rows }, (_, row) => spokeAt(angleAt(1 - (row + 0.5) / rows)));
  for (let column = 0; column < columns; column++) {
    const s = from + ((to - from) * (column + 0.5)) / columns;
    const section = sectionAt(s);
    for (let row = 0; row < rows; row++) {
      const spoke = spokes[row]!;
      zones[row * columns + column] = zoneAt(s, section.width * spoke.across, heightOf(section, spoke));
    }
  }
  zoneMaps.set(key, zones);
  return zones;
}

function canvasTexture(image: ImageData, isColor: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  if (isColor) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Trời, chân trời và mặt đất đủ để vỏ tàu và kính có vệt phản chiếu, không cần tải ảnh nào. */
let sky: DataTexture | undefined;
function skyReflection(): DataTexture {
  if (sky) return sky;
  const [wide, high] = [32, 64];
  const data = new Uint8Array(wide * high * 4);
  for (let row = 0; row < high; row++) {
    const up = (row + 0.5) / high - 0.5;
    const horizon = Math.exp(-((up - 0.03) ** 2) / 0.0012);
    const base = up > 0 ? [70 + 60 * up, 92 + 90 * up, 120 + 150 * up] : [34, 34, 30];
    for (let column = 0; column < wide; column++) {
      const color = base.map((channel, i) => Math.min(255, channel + horizon * [185, 160, 120][i]!));
      data.set([...color, 255], (row * wide + column) * 4);
    }
  }
  sky = new DataTexture(data, wide, high);
  sky.colorSpace = SRGBColorSpace;
  sky.mapping = EquirectangularReflectionMapping;
  sky.magFilter = LinearFilter;
  sky.minFilter = LinearFilter;
  sky.needsUpdate = true;
  return sky;
}

function paint(from: number, to: number, colors: TrainColors, wide: number, high: number): MeshStandardMaterial {
  const palette = zoneColors(colors);
  const zones = zoneMap(from, to, wide, high);
  const color = new ImageData(wide, high);
  const surface = new ImageData(wide, high);
  const glow = new ImageData(wide, high);
  const share = 1 / SAMPLES ** 2;
  for (let row = 0; row < high; row++) {
    for (let column = 0; column < wide; column++) {
      const at = (row * wide + column) * 4;
      let [r, g, b, rough, metal, lamp, pane] = [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < SAMPLES ** 2; i++) {
        const zone = zones[(row * SAMPLES + (i >> 1)) * wide * SAMPLES + column * SAMPLES + (i & 1)]!;
        const tint = palette[zone]!;
        r += tint[0]!;
        g += tint[1]!;
        b += tint[2]!;
        rough += FINISH[zone]![0];
        metal += FINISH[zone]![1];
        if (zone === Zone.Lamp) lamp += 1;
        if (zone === Zone.Window) pane += 1;
      }
      color.data.set([r * share, g * share, b * share, 255], at);
      // three đọc độ nhám ở kênh xanh lá, độ kim loại ở kênh xanh dương.
      surface.data.set([0, rough * share, metal * share, 255], at);
      glow.data.set([(lamp * 255 + pane * 92) * share, (lamp * 240 + pane * 62) * share, (lamp * 205 + pane * 28) * share, 255], at);
    }
  }
  const finish = canvasTexture(surface, false);
  return new MeshStandardMaterial({
    map: canvasTexture(color, true),
    roughnessMap: finish,
    metalnessMap: finish,
    roughness: 1,
    metalness: 1,
    emissive: "#ffffff",
    emissiveMap: canvasTexture(glow, true),
    envMap: skyReflection(),
    envMapIntensity: 0.9,
  });
}

function shell(from: number, to: number, rows: readonly number[], material: MeshStandardMaterial): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const spokes = Array.from({ length: AROUND + 1 }, (_, j) => spokeAt(angleAt(j / AROUND)));
  rows.forEach((s, i) => {
    const section = sectionAt(s);
    spokes.forEach((spoke, j) => {
      positions.push(section.width * spoke.across, heightOf(section, spoke), -s);
      uvs.push((s - from) / (to - from), j / AROUND);
      if (i === rows.length - 1 || j === AROUND) return;
      const a = i * (AROUND + 1) + j;
      const b = a + AROUND + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}

/** Mũi tàu cong gắt nhất ở chóp, nên chia dày ở đó. */
const NOSE_ROWS = Array.from({ length: 41 }, (_, i) => Math.max(1e-3, NOSE * (i / 40) ** 1.8));

/** Máy lạnh và cần lấy điện trên nóc. `middle` là khoảng cách từ mũi tới giữa toa. */
function roofGear(mesh: MeshBuilder, middle: number, hasPantograph: boolean): void {
  for (const s of [9.4, 20.4]) {
    mesh.block([1.7, 0.3, 2.6], "#787c80", [0, 3.7, middle - s]);
    for (let i = 0; i < 5; i++) mesh.box([1.1, 0.03, 0.07], "#24272a", [0, 3.86, middle - s - 0.6 + i * 0.3]);
  }
  if (!hasPantograph) return;
  const z = middle - 14.4;
  mesh.box([1.3, 0.12, 1.7], "#24272a", [0, 3.68, z]);
  for (const x of [-0.45, 0.45]) {
    for (const dz of [-0.65, 0.65]) mesh.tube(0.07, 0.07, 0.24, "#7a2f22", [x, 3.82, z + dz]);
    mesh.tube(0.045, 0.045, 1.7, "#a9adb0", [x * 0.8, 4.3, z], [1.16, 0, 0]);
    mesh.tube(0.035, 0.035, 1.4, "#a9adb0", [x * 0.7, 4.98, z + 0.24], [-1.08, 0, 0]);
  }
  for (const dz of [-0.45, -0.23]) mesh.tube(0.04, 0.04, 1.9, "#24272a", [0, 5.34, z + dz], [0, 0, Math.PI / 2]);
}

/** Gầm, bốn bánh mỗi cụm và khớp nối giữa hai toa. */
function chassis(length: number, hasGangway: boolean, isLead: boolean): Mesh {
  const mesh = new MeshBuilder();
  for (const end of [-1, 1]) {
    const z = end * (length / 2 - 3.2);
    mesh.box([2.5, 0.5, 3.4], "#23282a", [0, 0.62, z]);
    for (const x of [-1.1, 1.1]) for (const dz of [-1, 1]) mesh.tube(0.5, 0.5, 0.18, "#8d979a", [x, 0.42, z + dz], [0, 0, Math.PI / 2]);
  }
  mesh.box([2.1, 0.45, length * 0.34], "#3a4245", [0, 0.6, 0]);
  if (hasGangway) mesh.block([2.7, 2.7, 0.9], "#17191a", [0, 1.98, -length / 2 - 0.2]);
  if (isLead) mesh.block([1.7, 0.24, 1.5], "#23282a", [0, 0.36, length / 2 - 1.75]);
  roofGear(mesh, CAR - length / 2, isLead);
  return mesh.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.62 }));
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
  const noseSkin = paint(0, NOSE, colors, textureSize, textureSize);
  const bodySkin = paint(NOSE, CAR, colors, textureSize * 2, textureSize);
  return Array.from({ length: CARS }, (_, index) => {
    const group = new Group();
    const start = index === 0 ? 0 : NOSE;
    if (hasFlatbed && index === CARGO_CAR) {
      group.add(flatbed(colors.body));
      group.scale.setScalar(scale);
      return { group, length: (CAR - start) * scale };
    }
    if (index === 0) group.add(shell(0, NOSE, NOSE_ROWS, noseSkin));
    group.add(shell(NOSE, CAR, [NOSE, CAR], bodySkin));
    for (const part of group.children) part.position.z = (start + CAR) / 2;
    group.add(chassis(CAR - start, index < CARS - 1, index === 0));
    group.scale.setScalar(scale);
    return { group, length: (CAR - start) * scale };
  });
}
