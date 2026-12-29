import {
  BufferGeometry,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  type Material,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Grove, type TreeSpot } from "./journey-grove";
import { ROW, type GroundPoint, type JourneyLayout } from "./journey-layout";
import { MeshBuilder } from "./journey-mesh";

interface Paints {
  painted: Material;
  lamps: Material;
}

interface Pond extends GroundPoint {
  radius: number;
}

const POND_LEVEL = -0.1;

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

/** Thông ba tầng tán. Gốc tọa độ ở giữa cây như các cây cũ, để nắm nghiêng vẫn đúng chỗ. */
const pine = () =>
  shaded([
    new ConeGeometry(1, 1.25, 8).translate(0, -0.72, 0),
    new ConeGeometry(0.78, 1.15, 8).rotateY(0.4).translate(0, 0.02, 0),
    new ConeGeometry(0.52, 1.1, 8).rotateY(0.8).translate(0, 0.8, 0),
  ]);

/** Cây tán tròn ghép từ nhiều cụm lá. */
const oak = () =>
  shaded(
    ([[0, 0, 0, 0.82], [0.5, -0.14, 0.2, 0.58], [-0.48, -0.1, 0.22, 0.56], [0.1, 0.5, 0.08, 0.52]] as const).map(
      ([x, y, z, size]) => new IcosahedronGeometry(size, 1).translate(x, y, z),
    ),
  );

const bush = () =>
  shaded(([[0, 0, 0, 0.44], [0.34, -0.06, 0.1, 0.32]] as const).map(([x, y, z, size]) => new IcosahedronGeometry(size, 1).translate(x, y, z)));

const rock = () => shaded([new IcosahedronGeometry(0.5, 0).scale(1.2, 0.7, 0.9)]);

/** Mặt đất, hồ, cây cỏ và xóm nhà quanh đường ray. */
export class Land {
  readonly grove: Grove;
  private readonly ponds: Pond[];

  constructor(
    private readonly scene: Scene,
    private readonly layout: JourneyLayout,
    private readonly distanceToTrack: (x: number, z: number) => number,
    private readonly paints: Paints,
  ) {
    this.ponds = this.choosePonds();
    this.addGround();
    this.addPonds();
    this.grove = this.addPlants();
  }

  /** Hồ nằm giữa hai ga, trước đường ray, cách một ô mới có một hồ. */
  private choosePonds(): Pond[] {
    const { stations } = this.layout;
    return stations
      .slice(1)
      .map((station, i) => ({ x: (station.x + stations[i]!.x) / 2, z: station.z + 5.6, radius: 2 + (i % 3) * 0.3, sameRow: station.z === stations[i]!.z, i }))
      .filter(({ x, z, i, sameRow }) => sameRow && i % 3 === 1 && this.distanceToTrack(x, z) > 4.6);
  }

  private height(x: number, z: number): number {
    const hills = Math.sin(x * 0.11 + 1) * Math.cos(z * 0.13) * 2.2 + Math.sin(x * 0.05 - z * 0.07) * 2.8 + 1.6;
    let height = hills * smooth(4.5, 16, this.distanceToTrack(x, z)) - 0.12;
    for (const pond of this.ponds) {
      const away = Math.hypot(x - pond.x, z - pond.z);
      height += (POND_LEVEL - height) * (1 - smooth(pond.radius, pond.radius + 2.4, away));
    }
    return height;
  }

  private addGround() {
    const depth = 130 + this.layout.rows * ROW;
    const geometry = new PlaneGeometry(230, depth, 128, Math.round(depth / 1.8));
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    const colors: number[] = [];
    const [grass, light, dark] = ["#7da355", "#9cb966", "#5e8b4d"].map((color) => new Color(color)) as [Color, Color, Color];
    const mixed = new Color();
    for (let i = 0; i < position.count; i++) {
      const [x, z] = [position.getX(i), position.getZ(i)];
      position.setY(i, this.height(x, z));
      const tone = smooth(-1, 1, Math.sin(x * 0.21) * Math.cos(z * 0.17 + x * 0.05));
      mixed.copy(grass).lerp(tone > 0.5 ? light : dark, Math.abs(tone - 0.5) * 1.6);
      colors.push(mixed.r, mixed.g, mixed.b);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const ground = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private addPonds() {
    if (this.ponds.length === 0) return;
    const water = new MeshBuilder();
    const shore = new MeshBuilder();
    this.ponds.forEach(({ x, z, radius }, index) => {
      shore.tube(radius + 0.55, radius + 0.55, 0.04, "#cdbb88", [x, POND_LEVEL + 0.02, z]);
      water.tube(radius + 0.25, radius + 0.25, 0.04, "#5aa6ba", [x, POND_LEVEL + 0.03, z]).tube(radius * 0.6, radius * 0.6, 0.05, "#74bccb", [x - 0.3, POND_LEVEL + 0.03, z + 0.2]);
      for (let i = 0; i < 9; i++) {
        const angle = i * 0.7 + index;
        const [rx, rz] = [x + Math.cos(angle) * (radius + 0.15), z + Math.sin(angle) * (radius + 0.15)];
        if (i % 3 === 0) for (const lean of [-0.12, 0.05, 0.18]) shore.tube(0.02, 0.035, 0.8, "#6f9a4d", [rx + lean, 0.25, rz], [0, 0, -lean]).tube(0.05, 0.05, 0.2, "#7a4a32", [rx + lean * 2.4, 0.66, rz], [0, 0, -lean]);
        else shore.ball(0.2 + (i % 4) * 0.05, "#a9a598", [rx, -0.02, rz]);
      }
      for (const [dx, dz] of [[0.6, 0.5], [0.95, 0.15], [-0.7, -0.6]] as const) shore.tube(0.2, 0.2, 0.03, "#5f9a55", [x + dx, POND_LEVEL + 0.07, z + dz]);
      shore.ball(0.1, "#f2a7bd", [x + 0.6, POND_LEVEL + 0.12, z + 0.5]);
    });
    const surface = water.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.05 }));
    surface.castShadow = false;
    this.scene.add(surface, shore.build(this.paints.painted));
  }

  private isFree(x: number, z: number): boolean {
    return (
      this.distanceToTrack(x, z) > 3.1 &&
      !this.ponds.some((pond) => Math.hypot(pond.x - x, pond.z - z) < pond.radius + 1.3) &&
      !this.layout.stations.some((s) => Math.abs(s.x - x) < 6 && z - s.z > -10 && z - s.z < 6)
    );
  }

  private addPlants(): Grove {
    const random = sequence(5);
    const depth = 70 + this.layout.rows * ROW;
    const scatter = (count: number, minDistance = 0) => {
      const spots: TreeSpot[] = [];
      for (let tries = 0; tries < count * 12 && spots.length < count; tries++) {
        const x = (random() - 0.5) * 130;
        const z = (random() - 0.5) * depth;
        const size = 0.8 + random() * 0.8;
        if (this.distanceToTrack(x, z) < minDistance || !this.isFree(x, z)) continue;
        spots.push({ x, y: this.height(x, z), z, size });
      }
      return spots;
    };
    const helper = new Object3D();
    const plant = (geometry: BufferGeometry, spots: TreeSpot[], lift: number, colors: string[]) => {
      const mesh = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.95, vertexColors: true }), spots.length);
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
    const trees = [
      plant(pine(), scatter(200), 1.75, ["#4c8453", "#5b9459", "#3f7550"]),
      plant(oak(), scatter(140), 1.7, ["#7fb057", "#9cc463", "#e6a04b", "#6a9e54"]),
    ];
    plant(bush(), scatter(130), 0.25, ["#76a753", "#8dbb5e", "#5f9150"]);
    plant(rock(), scatter(60), 0.12, ["#b9b4a6", "#a29d90"]);
    this.addVillage(trees.flatMap(({ spots }) => spots), scatter(22, 5), scatter(170));
    return new Grove(trees);
  }

  /** Thân cây, nhà dân và hoa dại. */
  private addVillage(trees: TreeSpot[], homes: TreeSpot[], flowers: TreeSpot[]) {
    const mesh = new MeshBuilder();
    const windows = new MeshBuilder();
    for (const { x, y, z } of trees) mesh.box([0.2, 1.2, 0.2], "#6b4a38", [x, y + 0.45, z]);
    flowers.forEach(({ x, y, z }, i) => {
      for (const [dx, dz] of [[0, 0], [0.24, 0.12], [-0.16, 0.22]] as const) mesh.box([0.1, 0.1, 0.1], ["#fff6e0", "#f2c14e", "#e88fa8"][i % 3]!, [x + dx, y + 0.12, z + dz], [0.6, i, 0]);
    });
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
