import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  Object3D,
  PlaneGeometry,
  CanvasTexture,
  RepeatWrapping,
  type Material,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Grove, type TreeSpot } from "./journey-grove";
import { Fields, fieldReach } from "./journey-fields";
import { ROW, type JourneyLayout } from "./journey-layout";
import { MeshBuilder } from "./journey-mesh";
import { toonMaterial } from "./toon";

interface Paints {
  painted: Material;
  lamps: Material;
}

/** Số giả ngẫu nhiên cố định, để cây cối đứng yên chỗ cũ mỗi lần mở trang. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Bóng tối dần xuống chân tán, để cây có khối dù ở xa. */
function shaded(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));
  parts.forEach((part) => part.dispose());
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const position = geometry.getAttribute("position");
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const tone = 0.62 + 0.45 * smooth(min.y, max.y, position.getY(i));
    colors.push(tone, tone, tone * 0.94);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}

const leaves = (clumps: readonly (readonly [number, number, number, number])[]) =>
  shaded(clumps.map(([x, y, z, size]) => new IcosahedronGeometry(size, 2).translate(x, y, z)));

/** Cây tán rộng ghép từ cụm lá tròn, to dần xuống dưới như mây. */
const canopy = () =>
  leaves([[0, 0, 0, 0.9], [0.82, -0.22, 0.16, 0.62], [-0.8, -0.18, 0.2, 0.64], [0.3, 0.56, -0.05, 0.62], [-0.36, 0.46, 0.14, 0.56], [0.14, -0.14, 0.68, 0.56]]);

/** Cây cao, tán xếp tầng. */
const tall = () => leaves([[0, -0.66, 0, 0.66], [0.3, -0.1, 0.12, 0.56], [-0.26, 0.24, 0.02, 0.52], [0.08, 0.78, 0.04, 0.42]]);

const bush = () => leaves([[0, 0, 0, 0.44], [0.38, -0.08, 0.1, 0.3], [-0.34, -0.06, 0.12, 0.28]]);

/** Vệt cọ đậm nhạt trên cỏ, để mặt đất có nét vẽ tay. */
function brushwork(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f4f4f4";
  context.fillRect(0, 0, 512, 512);
  const random = sequence(23);
  for (let i = 0; i < 900; i++) {
    const [x, y, size] = [random() * 512, random() * 512, 5 + random() * 13];
    context.fillStyle = random() > 0.5 ? "rgba(255,255,255,0.5)" : "rgba(196,206,196,0.42)";
    // Vẽ lặp qua mép để ảnh nối liền khi trải nhiều lần.
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]] as const) {
      context.beginPath();
      context.ellipse(x + dx, y + dy, size, size * 0.34, -0.5, 0, Math.PI * 2);
      context.fill();
    }
  }
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(16, 16);
  return map;
}

/** Cánh đồng ở giữa, đồi cây và xóm nhà bao quanh. */
export class Land {
  readonly grove: Grove;
  private readonly fields: Fields;
  private readonly reach: { x: number; z: number };

  constructor(
    private readonly scene: Scene,
    private readonly layout: JourneyLayout,
    private readonly distanceToTrack: (x: number, z: number) => number,
    private readonly paints: Paints,
  ) {
    this.reach = fieldReach(layout);
    this.fields = new Fields(scene, layout, distanceToTrack);
    this.addGround();
    this.grove = this.addPlants();
  }

  /** Đất phẳng trong cánh đồng, dâng thành đồi ở ngoài. */
  private height(x: number, z: number): number {
    const outside = Math.hypot(Math.max(0, Math.abs(x) - this.reach.x), Math.max(0, Math.abs(z) - this.reach.z));
    const hills = 3.4 + Math.sin(x * 0.13 + 1) * 1.7 + Math.cos(z * 0.16 + x * 0.06) * 1.9;
    return hills * smooth(3, 19, outside) - 0.13;
  }

  private addGround() {
    const depth = 130 + this.layout.rows * ROW;
    const geometry = new PlaneGeometry(230, depth, 128, Math.round(depth / 1.8));
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    const colors: number[] = [];
    const [grass, sunny, shade] = ["#5fa873", "#9ccb78", "#2f7478"].map((color) => new Color(color)) as [Color, Color, Color];
    const mixed = new Color();
    for (let i = 0; i < position.count; i++) {
      const [x, z] = [position.getX(i), position.getZ(i)];
      position.setY(i, this.height(x, z));
      mixed.copy(grass).lerp(sunny, smooth(0, 1, Math.sin(x * 0.21) * Math.cos(z * 0.17 + x * 0.05)));
      // Bóng mây trôi trên đồi.
      mixed.lerp(shade, 0.75 * smooth(0.25, 0.5, Math.sin(x * 0.09 + 2) * Math.sin(z * 0.11 - x * 0.03)));
      colors.push(mixed.r, mixed.g, mixed.b);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const ground = new Mesh(geometry, toonMaterial(brushwork()));
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private isFree(x: number, z: number): boolean {
    return (
      this.distanceToTrack(x, z) > 3.1 &&
      !this.fields.has(x, z, 0.5) &&
      !this.layout.stations.some((s) => Math.abs(s.x - x) < 6 && z - s.z > -10 && z - s.z < 6)
    );
  }

  private addPlants(): Grove {
    const random = sequence(5);
    const [wide, deep] = [this.reach.x + 26, this.reach.z + 24];
    /** Cây mọc thành cụm quanh vài tâm, chừa khoảng trống giữa các cụm. */
    const clusters = (groups: number, each: number, spread: number) => {
      const spots: TreeSpot[] = [];
      for (let tries = 0, made = 0; tries < groups * 20 && made < groups; tries++) {
        const [cx, cz] = [(random() * 2 - 1) * wide, (random() * 2 - 1) * deep];
        if (!this.isFree(cx, cz)) continue;
        made++;
        for (let i = 0; i < each; i++) {
          const [angle, away] = [random() * Math.PI * 2, Math.sqrt(random()) * spread];
          const [x, z] = [cx + Math.cos(angle) * away, cz + Math.sin(angle) * away];
          if (this.isFree(x, z)) spots.push({ x, y: this.height(x, z), z, size: 0.9 + random() * 0.9 });
        }
      }
      return spots;
    };
    const helper = new Object3D();
    const plant = (geometry: BufferGeometry, spots: TreeSpot[], lift: number, colors: string[]) => {
      const mesh = new InstancedMesh(geometry, toonMaterial(), spots.length);
      spots.forEach((spot, i) => {
        helper.position.set(spot.x, spot.y + lift * spot.size, spot.z);
        helper.scale.setScalar(spot.size);
        helper.updateMatrix();
        mesh.setMatrixAt(i, helper.matrix);
        mesh.setColorAt(i, new Color(colors[i % colors.length]));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      return { mesh, spots, lift };
    };
    const inFields = this.fields.clearings.flatMap(({ x, z }, i) =>
      [[-1.7, 0.2], [0.3, -0.5], [1.9, 0.4]].slice(0, 2 + (i % 2)).map(([dx, dz]) => ({ x: x + dx!, y: this.height(x, z), z: z + dz!, size: 0.85 + random() * 0.45 })),
    );
    const trees = [
      plant(canopy(), [...inFields, ...clusters(46, 6, 4.4)], 1.6, ["#5fa94e", "#7cc058", "#4a9655", "#8fcb5f"]),
      plant(tall(), clusters(30, 5, 3.2), 1.9, ["#3f8f5c", "#4fa05a", "#68b25a"]),
      // Phượng đỏ, mỗi cụm một hai cây làm điểm nhấn.
      plant(canopy(), clusters(12, 1, 1), 1.6, ["#f0643c", "#f58a4a"]),
    ];
    plant(bush(), clusters(40, 4, 3), 0.22, ["#6fb552", "#93cd62", "#57a257"]);
    this.addVillage(trees.flatMap(({ spots }) => spots), clusters(6, 3, 4.5).filter((spot, i, all) => all.findIndex((other) => Math.hypot(other.x - spot.x, other.z - spot.z) < 3.4) === i));
    return new Grove(trees);
  }

  /** Thân cây và nhà dân. */
  private addVillage(trees: TreeSpot[], homes: TreeSpot[]) {
    const mesh = new MeshBuilder();
    const windows = new MeshBuilder();
    for (const { x, y, z } of trees) mesh.tube(0.1, 0.17, 1.6, "#7a5240", [x, y + 0.6, z]);
    homes.forEach(({ x, y, z }, i) => {
      const roof = ["#b5533c", "#8f5a45", "#4f6b78"][i % 3]!;
      mesh.block([2.1, 1.3, 1.6], ["#f6eddb", "#ecd9b8", "#e4ebe6"][i % 3]!, [x, y + 0.6, z]).gable([2.5, 0.85, 2.1], roof, [x, y + 1.25, z]);
      mesh.box([0.28, 0.6, 0.28], "#8d5442", [x + 0.6, y + 2, z - 0.35]).box([0.4, 0.75, 0.05], "#8a5a3b", [x, y + 0.4, z + 0.81]);
      for (const side of [-1, 1]) {
        mesh.box([0.52, 0.56, 0.03], "#fbf6ea", [x + side * 0.65, y + 0.72, z + 0.81]);
        windows.box([0.4, 0.44, 0.05], "#fff3da", [x + side * 0.65, y + 0.72, z + 0.82]);
      }
    });
    this.scene.add(mesh.build(this.paints.painted), windows.build(this.paints.lamps));
  }
}
