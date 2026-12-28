import {
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DirectionalLight,
  Fog,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Float32BufferAttribute,
  SRGBColorSpace,
  Scene,
  Sprite,
  Vector3,
  type BufferGeometry,
  type Raycaster,
} from "three";
import { Cargo, type CargoItem } from "./journey-cargo";
import { Grove } from "./journey-grove";
import { stationAt, type JourneyLayout } from "./journey-layout";
import { Birds, Smoke } from "./journey-life";
import { MeshBuilder } from "./journey-mesh";
import { MACHINE_PARTS } from "./journey-parts";
import { buildTrain, CARGO_CAR, type TrainColors } from "./journey-train";

const TIE_GAP = 0.62;
const TRACK_SAMPLES = 400;
const CAR_GAP = 0.16;
/** Mũi tàu dừng quá giữa ga một chút để toa đầu nằm trước nhà chờ. */
const STOP_AHEAD = 2.6;
const PLATFORM_BACK = 4.7;

interface Mood {
  sky: string;
  sun: number;
  sunColor: string;
  ambient: number;
  lamp: number;
}

const DAY: Mood = { sky: "#b9d18a", sun: 4.4, sunColor: "#fff1d6", ambient: 1.7, lamp: 0 };
const NIGHT: Mood = { sky: "#0d1b2a", sun: 1.2, sunColor: "#9db8e8", ambient: 0.8, lamp: 5 };

/** Số giả ngẫu nhiên cố định, để cây cối đứng yên chỗ cũ mỗi lần mở trang. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Biển tên ga cuối. */
function signFace(text: string, background: string, at: Vector3): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 106;
  const context = canvas.getContext("2d")!;
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#fff6e4";
  context.font = '700 84px "Barlow Condensed", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, 256, 57);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const face = new Mesh(new PlaneGeometry(5.8, 1.2), new MeshStandardMaterial({ map, roughness: 0.6 }));
  face.position.copy(at);
  return face;
}

export type Picked = { kind: "crate" | "station"; index: number } | { kind: "train" } | { kind: "tree"; key: string };

export class JourneyScene {
  readonly scene = new Scene();
  readonly stops: number[];
  readonly smoke = new Smoke(this.scene);
  readonly birds = new Birds(this.scene, 62);
  readonly cargo: Cargo | null;
  grove!: Grove;
  private hop = 0;
  private readonly curve: CatmullRomCurve3;
  readonly length: number;
  private readonly samples: Vector3[];
  private readonly parts: Mesh[] = [];
  private readonly train;
  private readonly sun = new DirectionalLight();
  private readonly ambient = new HemisphereLight("#ffffff", "#8a9a6a");
  private readonly painted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  private readonly unbuilt = new MeshStandardMaterial({ color: "#a9b4b2", roughness: 0.85 });
  private readonly lamps = new MeshStandardMaterial({ color: "#fff3da", emissive: "#ffcf87", emissiveIntensity: 0 });

  constructor(
    private readonly layout: JourneyLayout,
    colors: TrainColors,
    finalLabel: string,
    hasCargo: boolean,
  ) {
    this.curve = new CatmullRomCurve3(layout.track.map(({ x, z }) => new Vector3(x, 0, z)), false, "centripetal");
    this.curve.arcLengthDivisions = TRACK_SAMPLES;
    this.length = this.curve.getLength();
    this.samples = this.curve.getSpacedPoints(TRACK_SAMPLES);
    this.stops = layout.stations.map((station) => this.nearestStop(station.x, station.z));
    this.train = buildTrain(colors, undefined, undefined, hasCargo);
    this.cargo = hasCargo ? new Cargo(this.scene, this.painted, this.train[CARGO_CAR]!.group) : null;
    for (const { group } of this.train) this.scene.add(group);
    this.addGround();
    this.addTrack();
    this.addNature();
    this.addStations(colors.body, finalLabel);
    this.addSun();
  }

  setNight(night: boolean) {
    const mood = night ? NIGHT : DAY;
    this.scene.background = new Color(mood.sky);
    this.scene.fog = new Fog(mood.sky, 130, 300);
    this.sun.intensity = mood.sun;
    this.sun.color.set(mood.sunColor);
    this.ambient.intensity = mood.ambient;
    this.lamps.emissiveIntensity = mood.lamp;
  }

  /** Tuần xong thì phần máy ở ga đó hiện màu, chưa xong thì còn là khối xám. */
  setBuilt(done: readonly boolean[]) {
    this.parts.forEach((part, i) => (part.material = done[i] ? this.painted : this.unbuilt));
  }

  /** `at` là vị trí đầu tàu trên đường ray, 0 đến 1. */
  placeTrain(at: number) {
    let head = at + STOP_AHEAD / this.length;
    for (const { group, length } of this.train) {
      const middle = head - length / 2 / this.length;
      group.visible = middle > 0.001;
      const u = Math.min(0.999, Math.max(0.001, middle));
      const point = this.curve.getPointAt(u);
      const direction = this.curve.getTangentAt(u);
      // Tàu nhún lần lượt từng toa, đầu tàu trước.
      const bounce = Math.max(0, Math.sin((this.hop - (at * this.length + STOP_AHEAD - middle * this.length) * 0.012) * Math.PI * 3));
      group.position.set(point.x, 0.1 + (this.hop > 0 ? bounce * 0.55 : 0), point.z);
      group.rotation.y = Math.atan2(direction.x, direction.z);
      head -= (length + CAR_GAP) / this.length;
    }
  }

  /** `amount` từ 1 về 0 trong lúc tàu nhún chào. */
  setHop(amount: number) {
    this.hop = amount;
  }

  /** Chỗ khói bay ra: nóc đầu tàu. */
  chimney(): Vector3 {
    return this.train[0]!.group.position.clone().setY(1.5);
  }

  /** Máy ở ga nhô lên khi được chỉ vào, và quay theo tay kéo. */
  poseStation(index: number, lift: number, turn: number) {
    const part = this.parts[index];
    if (!part) return;
    part.position.y = 0.3 + lift * 0.7;
    part.rotation.y = turn;
    part.scale.setScalar(1.45 * (1 + lift * 0.16));
  }

  setCargo(items: readonly CargoItem[], station: number) {
    this.cargo?.set(items, this.layout.stations[station]!);
  }

  isOnTrain({ x, z }: { x: number; z: number }, reach: number): boolean {
    return this.train.some(({ group, length }) => {
      if (!group.visible) return false;
      const [dx, dz] = [x - group.position.x, z - group.position.z];
      const [sin, cos] = [Math.sin(group.rotation.y), Math.cos(group.rotation.y)];
      return Math.abs(dx * sin + dz * cos) < length / 2 + reach / 2 && Math.abs(dx * cos - dz * sin) < reach;
    });
  }

  /** Vật nằm dưới con trỏ, trừ thùng hàng. */
  pick(ray: Raycaster, ground: Vector3 | null, reach: number): Picked | null {
    if (ground && this.isOnTrain(ground, reach)) return { kind: "train" };
    const part = ray.intersectObjects(this.parts, false)[0];
    if (part) return { kind: "station", index: this.parts.indexOf(part.object as Mesh) };
    const tree = this.grove && ray.intersectObjects(this.grove.meshes, false)[0];
    if (tree) return { kind: "tree", key: this.grove.grab(tree.object, tree.instanceId!) };
    const station = ground ? stationAt(this.layout.stations, ground) : -1;
    return station >= 0 ? { kind: "station", index: station } : null;
  }

  /** Điểm trên ray gần con trỏ nhất, chỉ tìm quanh `around` để tàu không nhảy sang hàng ray khác. */
  followTrack({ x, z }: { x: number; z: number }, around: number): number {
    const center = Math.round(around * TRACK_SAMPLES);
    const span = Math.round((9 / this.length) * TRACK_SAMPLES);
    let best = center;
    let nearest = Infinity;
    for (let i = Math.max(0, center - span); i <= Math.min(TRACK_SAMPLES, center + span); i++) {
      const point = this.samples[i]!;
      const distance = Math.hypot(point.x - x, point.z - z);
      if (distance < nearest) [best, nearest] = [i, distance];
    }
    return best / TRACK_SAMPLES;
  }

  dispose() {
    const materials = new Set<Material>([this.painted, this.unbuilt]);
    this.scene.traverse((object) => {
      if (object instanceof Sprite) {
        object.material.map?.dispose();
        object.material.dispose();
      }
      if (!(object instanceof Mesh)) return;
      (object.geometry as BufferGeometry).dispose();
      materials.add(object.material as Material);
    });
    for (const material of materials) {
      if (material instanceof MeshStandardMaterial) material.map?.dispose();
      material.dispose();
    }
    this.sun.shadow.map?.dispose();
  }

  private nearestStop(x: number, z: number): number {
    let best = 0;
    this.samples.forEach((point, i) => {
      const nearest = this.samples[best]!;
      if (Math.hypot(point.x - x, point.z - z) < Math.hypot(nearest.x - x, nearest.z - z)) best = i;
    });
    return best / TRACK_SAMPLES;
  }

  private distanceToTrack(x: number, z: number): number {
    let nearest = Infinity;
    for (let i = 0; i <= TRACK_SAMPLES; i += 3) {
      const point = this.samples[i]!;
      nearest = Math.min(nearest, Math.hypot(point.x - x, point.z - z));
    }
    return nearest;
  }

  private groundHeight(x: number, z: number, distance: number): number {
    const hills = Math.sin(x * 0.11 + 1) * Math.cos(z * 0.13) * 2.2 + Math.sin(x * 0.05 - z * 0.07) * 2.8 + 1.6;
    return hills * smooth(4.5, 16, distance) - 0.12;
  }

  private addGround() {
    const depth = 130 + this.layout.rows * 15;
    const geometry = new PlaneGeometry(230, depth, 150, Math.round(depth / 1.6));
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    const colors: number[] = [];
    const [grass, light, dark] = ["#7fa356", "#9db865", "#5f8a4e"].map((color) => new Color(color)) as [Color, Color, Color];
    const mixed = new Color();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      position.setY(i, this.groundHeight(x, z, this.distanceToTrack(x, z)));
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

  private addTrack() {
    const mesh = new MeshBuilder();
    const ties = Math.floor(this.length / TIE_GAP);
    for (let i = 0; i < ties; i++) {
      const u = (i + 0.5) / ties;
      const point = this.curve.getPointAt(u);
      const direction = this.curve.getTangentAt(u);
      const turn = [0, -Math.atan2(direction.z, direction.x), 0] as const;
      const side = (offset: number, y: number) => [point.x - direction.z * offset, y, point.z + direction.x * offset] as const;
      mesh.box([0.75, 0.06, 2.4], "#b3a896", side(0, -0.03), turn);
      mesh.box([0.24, 0.1, 1.5], "#7d766a", side(0, 0.04), turn);
      for (const rail of [-0.42, 0.42]) mesh.box([0.7, 0.08, 0.09], "#c3c9ca", side(rail, 0.13), turn);
    }
    const track = mesh.build(this.painted);
    track.castShadow = false;
    this.scene.add(track);
  }

  private addNature() {
    const random = sequence(5);
    const depth = 70 + this.layout.rows * 15;
    const isFree = (x: number, z: number) =>
      this.distanceToTrack(x, z) > 3.1 &&
      !this.layout.stations.some((s) => Math.abs(s.x - x) < 5 && z - s.z > -10 && z - s.z < 6);
    const scatter = (count: number, minDistance = 0) => {
      const spots: { x: number; y: number; z: number; size: number }[] = [];
      for (let tries = 0; tries < count * 12 && spots.length < count; tries++) {
        const x = (random() - 0.5) * 130;
        const z = (random() - 0.5) * depth;
        const distance = this.distanceToTrack(x, z);
        if (distance < minDistance || !isFree(x, z)) continue;
        spots.push({ x, y: this.groundHeight(x, z, distance), z, size: 0.8 + random() * 0.8 });
      }
      return spots;
    };
    type Spot = ReturnType<typeof scatter>[number];
    const helper = new Object3D();
    const plant = (geometry: BufferGeometry, spots: Spot[], lift: number, colors: string[]) => {
      const mesh = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.95 }), spots.length);
      spots.forEach((spot, i) => {
        const { size } = spot;
        helper.position.set(spot.x, spot.y + lift * size, spot.z);
        helper.scale.setScalar(size);
        helper.updateMatrix();
        mesh.setMatrixAt(i, helper.matrix);
        mesh.setColorAt(i, new Color(colors[i % colors.length]));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };
    const pines = scatter(210);
    const oaks = scatter(150);
    this.grove = new Grove([
      { mesh: plant(new ConeGeometry(0.85, 2.7, 9), pines, 1.75, ["#3f6e46", "#4d7f4f", "#345f42"]), spots: pines, lift: 1.75 },
      { mesh: plant(new IcosahedronGeometry(1, 2), oaks, 1.7, ["#6d9a4a", "#8bb055", "#d98f3d", "#5c8b48"]), spots: oaks, lift: 1.7 },
    ]);

    const houses = new MeshBuilder();
    const windows = new MeshBuilder();
    for (const { x, y, z } of [...pines, ...oaks]) houses.box([0.2, 1.2, 0.2], "#6b4a38", [x, y + 0.45, z]);
    scatter(24, 5).forEach(({ x, y, z }, i) => {
      houses.box([2, 1.3, 1.6], ["#f1ece0", "#e9d3b0", "#dfe6e2"][i % 3]!, [x, y + 0.6, z]);
      for (const side of [-1, 1]) {
        const roof = ["#b04a32", "#8c4a3a", "#4a5f69"][i % 3]!;
        houses.box([2.3, 0.12, 1.25], roof, [x, y + 1.5, z + side * 0.48], [side * 0.6, 0, 0]);
        windows.box([0.4, 0.45, 0.04], "#fff3da", [x + side * 0.5, y + 0.65, z + 0.81]);
      }
    });
    this.scene.add(houses.build(this.painted), windows.build(this.lamps));
  }

  private addStations(sign: string, finalLabel: string) {
    const mesh = new MeshBuilder();
    const lights = new MeshBuilder();
    this.layout.stations.forEach(({ x, z }, index) => {
      mesh.box([7, 0.42, 2.1], "#cfc8b8", [x, 0.1, z - 2.1]).box([7, 0.05, 0.16], "#e2a93b", [x, 0.34, z - 1.2]);
      mesh.box([4.6, 0.42, 3.6], "#cfc8b8", [x + 0.3, 0.1, z - 4.8]);
      for (const side of [-1, 1]) {
        mesh.box([0.1, 1.7, 0.1], "#e9e6dc", [x - 2.3 + side * 0.9, 1.1, z - 2.3]);
        mesh.box([0.08, 1.9, 0.08], "#e9e6dc", [x + side * 3.2, 1.2, z - 3]);
        lights.ball(0.17, "#fff3da", [x + side * 3.2, 2.2, z - 3]);
      }
      mesh.box([2.6, 0.08, 1.7], "#dfe6e2", [x - 2.3, 2, z - 2.2]).box([1.4, 0.07, 0.4], "#a8683f", [x - 2.3, 0.65, z - 2.4]);
      if (index === this.layout.stations.length - 1) {
        for (const side of [-1, 1]) mesh.box([0.6, 1.7, 0.6], "#f4efe3", [x + side * 2.2, 0.95, z - 3.6]);
        // Biển thấp để không che nhãn của hàng ga phía sau.
        mesh.box([6, 1.3, 0.3], sign, [x, 2.1, z - 3.6]);
        return;
      }
      const builder = new MeshBuilder();
      MACHINE_PARTS[index % MACHINE_PARTS.length]!(builder);
      const part = builder.build(this.unbuilt);
      part.position.set(x + 0.6, 0.3, z - PLATFORM_BACK);
      part.scale.setScalar(1.45);
      this.parts.push(part);
      this.scene.add(part);
    });
    this.scene.add(mesh.build(this.painted), lights.build(this.lamps));
    const last = this.layout.stations.at(-1)!;
    this.scene.add(signFace(finalLabel, sign, new Vector3(last.x, 2.1, last.z - 3.44)));
  }

  private addSun() {
    const reach = 26 + this.layout.rows * 5;
    this.sun.position.set(26, 40, 24);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.08;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 140 });
    this.scene.add(this.sun, this.sun.target, this.ambient);
  }
}
