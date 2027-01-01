import { BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, RepeatWrapping, SRGBColorSpace, type Scene } from "three";
import { CELL, ROW, type GroundPoint, type JourneyLayout } from "./journey-layout";
import { toonMaterial } from "./toon";

/** Một thửa ruộng, tọa độ trước khi uốn. `stage`: 0 mới cấy, 1 đang xanh, 2 đã chín. */
interface Plot extends GroundPoint {
  wide: number;
  deep: number;
  stage: 0 | 1 | 2;
}

const WIDTHS = [7.5, 5.5, 10, 6.5, 12, 8.5] as const;
const DEEP = 4.3;
/** Bờ ruộng giữa hai thửa. */
const BANK = 0.5;
const WATER = -0.06;
const RICE = [
  { color: "#5d9a68", tip: "#b7e08a", height: 0.3, gap: 0.72 },
  { color: "#2f7f5f", tip: "#8fd07a", height: 0.52, gap: 0.5 },
  { color: "#a8743a", tip: "#ffd27a", height: 0.56, gap: 0.5 },
] as const;
/** Màu nhân lên ảnh trời: thửa mới cấy soi rõ trời, thửa dày lúa thì nước khuất gần hết. */
const WATER_TINT = [[1, 1, 1], [0.3, 0.5, 0.45], [0.62, 0.42, 0.32]] as const;

/** Uốn bờ ruộng theo thế đất, để cánh đồng không thành bàn cờ. */
const bend = (x: number, z: number) =>
  [x + Math.sin(z * 0.19 + 0.6) * 1.7 + Math.sin(z * 0.07) * 1.4, z + Math.sin(x * 0.085 + 1.1) * 1.3] as const;

/** Trời chạng vạng và mây vẽ bằng cọ, soi xuống mặt nước ruộng. */
function skyInWater(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, 0, 512);
  for (const [at, color] of [[0, "#4d5fa8"], [0.3, "#8a78ba"], [0.5, "#e59a9f"], [0.62, "#ffc793"], [0.76, "#c988ac"], [1, "#4d5fa8"]] as const) sky.addColorStop(at, color);
  context.fillStyle = sky;
  context.fillRect(0, 0, 512, 512);
  for (const [x, y, size] of [[130, 120, 46], [360, 250, 58], [190, 395, 40], [430, 60, 30]] as const) {
    for (const [tone, drop] of [["rgba(150,110,168,0.45)", 9], ["rgba(255,206,178,0.92)", 0]] as const) {
      context.fillStyle = tone;
      context.beginPath();
      for (const [dx, dy, r] of [[-1.5, 0.3, 0.42], [-0.65, -0.05, 0.66], [0.3, -0.2, 0.72], [1.2, 0.22, 0.5]] as const) {
        context.moveTo(x + dx * size + r * size, y + dy * size * 0.6 + drop);
        context.ellipse(x + dx * size, y + dy * size * 0.6 + drop, r * size, r * size * 0.4, 0, 0, Math.PI * 2);
      }
      context.fill();
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  return map;
}

/** Đường bao thửa: chữ nhật bo góc đã uốn. */
function outline({ x, z, wide, deep }: Plot, grow: number): (readonly [number, number])[] {
  return Array.from({ length: 28 }, (_, i) => {
    const angle = (i / 28) * Math.PI * 2;
    const round = (value: number) => Math.sign(value) * Math.abs(value) ** 0.3;
    return bend(x + round(Math.cos(angle)) * (wide / 2 + grow), z + round(Math.sin(angle)) * (deep / 2 + grow));
  });
}

/** Khóm lúa: ba lá cong tỏa ra, gốc đậm ngọn sáng. */
function tuft({ color, tip, height }: (typeof RICE)[number]): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const [low, high] = [new Color(color), new Color(tip)];
  for (let leaf = 0; leaf < 4; leaf++) {
    const angle = leaf * 1.57 + 0.4;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    positions.push(-dz * 0.09, 0, dx * 0.07, dz * 0.07, 0, -dx * 0.07, dx * 0.16, height, dz * 0.16);
    for (const tone of [low, low, high]) colors.push(tone.r, tone.g, tone.b);
    for (let corner = 0; corner < 3; corner++) normals.push(0, 1, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  return geometry;
}

/** Nửa bề rộng và nửa bề sâu của cánh đồng. Ngoài khoảng này là đồi. */
export const fieldReach = ({ stations, rows }: JourneyLayout) => ({
  x: Math.max(...stations.map(({ x }) => Math.abs(x))) + CELL,
  z: (rows / 2) * ROW + 5,
});

/** Cánh đồng chia thửa lấp kín khoảng trống giữa các hàng ga. */
export class Fields {
  /** Chỗ để trống giữa ruộng, dành cho cụm cây. */
  readonly clearings: GroundPoint[] = [];
  private readonly plots: Plot[];

  constructor(
    private readonly scene: Scene,
    private readonly layout: JourneyLayout,
    private readonly distanceToTrack: (x: number, z: number) => number,
  ) {
    this.plots = this.divide();
    this.addBanks();
    this.addWater();
    RICE.forEach((_, stage) => this.addRice(stage as Plot["stage"]));
  }

  has(x: number, z: number, margin = 0): boolean {
    return this.plots.some((plot) => {
      const [px, pz] = bend(plot.x, plot.z);
      return Math.abs(px - x) < plot.wide / 2 + margin && Math.abs(pz - z) < plot.deep / 2 + margin;
    });
  }

  private divide(): Plot[] {
    const reach = fieldReach(this.layout);
    const plots: Plot[] = [];
    for (let row = 0, z = -reach.z + DEEP / 2; z < reach.z; row++, z += DEEP) {
      let left = -reach.x + ((row * 5) % 4);
      for (let column = 0; left + WIDTHS[(row * 2 + column) % WIDTHS.length]! <= reach.x; column++) {
        const wide = WIDTHS[(row * 2 + column) % WIDTHS.length]!;
        const plot: Plot = { x: left + wide / 2, z, wide: wide - BANK, deep: DEEP - BANK, stage: ([0, 1, 0, 0, 2, 0, 1, 0, 1] as const)[(row * 4 + column) % 9]! };
        left += wide;
        const isClear = outline(plot, 0.2).every(
          ([x, pz]) =>
            this.distanceToTrack(x, pz) > 2.2 && !this.layout.stations.some((s) => Math.abs(s.x - x) < 5.2 && pz - s.z > -8 && pz - s.z < 2),
        );
        if (!isClear) continue;
        if ((row * 5 + column * 3) % 11 === 4) {
          const [x, pz] = bend(plot.x, plot.z);
          this.clearings.push({ x, z: pz });
        } else plots.push(plot);
      }
    }
    return plots;
  }

  /** Vẽ các thửa thành miếng phẳng ở độ cao `y`, to ra `grow` mỗi phía. */
  private flat(y: number, grow: number, tint: (plot: Plot) => readonly [number, number, number]): BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    for (const plot of this.plots) {
      const edge = outline(plot, grow);
      const center = bend(plot.x, plot.z);
      edge.forEach((point, i) => {
        // Ảnh trời trải theo mặt đất chứ không theo thửa, nên đám mây nối liền qua các bờ ruộng.
        for (const [x, z] of [center, edge[(i + 1) % edge.length]!, point]) {
          positions.push(x, y, z);
          uvs.push(x / 42, z / 30);
          colors.push(...tint(plot));
        }
      });
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Mặt nước tự sáng theo ảnh trời, không theo đèn trong cảnh. */
  private addWater() {
    this.scene.add(new Mesh(this.flat(WATER, 0, ({ stage }) => WATER_TINT[stage]), new MeshBasicMaterial({ vertexColors: true, map: skyInWater() })));
  }

  /** Viền bùn sẫm quanh mép nước, tách nước khỏi bờ cỏ. */
  private addBanks() {
    this.scene.add(new Mesh(this.flat(WATER - 0.02, 0.13, () => [1, 1, 1]), new MeshBasicMaterial({ color: "#1f3a45" })));
  }

  private addRice(stage: Plot["stage"]) {
    const kind = RICE[stage];
    const helper = new Object3D();
    const places = this.plots
      .filter((plot) => plot.stage === stage)
      .flatMap(({ x, z, wide, deep }) => {
        const [across, down] = [Math.floor(wide / kind.gap), Math.floor(deep / kind.gap)];
        return Array.from({ length: across * down }, (_, i) =>
          bend(x + ((i % across) - (across - 1) / 2) * kind.gap, z + (Math.floor(i / across) - (down - 1) / 2) * kind.gap),
        );
      });
    const rice = new InstancedMesh(tuft(kind), toonMaterial(), places.length);
    rice.material.side = DoubleSide;
    places.forEach(([x, z], i) => {
      helper.position.set(x + Math.sin(i * 7.3) * 0.06, WATER, z + Math.cos(i * 3.1) * 0.06);
      helper.rotation.y = i * 1.9;
      helper.scale.setScalar(0.9 + ((i * 13) % 7) * 0.05);
      helper.updateMatrix();
      rice.setMatrixAt(i, helper.matrix);
    });
    rice.receiveShadow = true;
    this.scene.add(rice);
  }
}
