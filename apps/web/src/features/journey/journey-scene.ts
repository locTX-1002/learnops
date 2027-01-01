import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  Sprite,
  Vector3,
  type BufferGeometry,
  type Raycaster,
  type Texture,
} from "three";
import { Cargo, type CargoItem } from "./journey-cargo";
import type { Grove } from "./journey-grove";
import { Land } from "./journey-land";
import { stationAt, type JourneyLayout } from "./journey-layout";
import { Birds, Smoke } from "./journey-life";
import { MeshBuilder } from "./journey-mesh";
import { landmarkFor } from "./journey-parts";
import { buildTrain, CARGO_CAR, type TrainColors } from "./journey-train";
import { puffTexture } from "./puff-texture";
import { RouteLight } from "./route-light";
import { buildScaffold, buildStation, DECK } from "./station-kit";
import { inkOutline, toonMaterial } from "./toon";
import { addBufferStop, addTrackBed } from "./track-bed";

const TRACK_SAMPLES = 400;
const CAR_GAP = 0.16;
/** Mũi tàu dừng quá giữa ga một chút để toa đầu nằm trước nhà chờ. */
const STOP_AHEAD = 2.6;
/** Công trình đứng bên phải nhà ga, trên khoảng nền phía sau sân. */
const LANDMARK = { x: 1.75, z: -5.2, scale: 1.3 };
/** Màu của công trình chưa tới lượt: nhạt đi nhưng vẫn ra hình. */
const PALE = new Color("#cfd0c6");

interface Mood {
  sky: string;
  sun: number;
  sunColor: string;
  ambient: number;
  lamp: number;
}

const DAY: Mood = { sky: "#bfe0f2", sun: 2.5, sunColor: "#ffefcf", ambient: 1.7, lamp: 0 };
const NIGHT: Mood = { sky: "#5a5f9c", sun: 2.1, sunColor: "#ffc9ae", ambient: 1.45, lamp: 6 };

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
  const face = new Mesh(new PlaneGeometry(4.2, 0.87), new MeshStandardMaterial({ map, roughness: 0.6 }));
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
  readonly grove: Grove;
  private hop = 0;
  private readonly glow = new MeshBasicMaterial({
    map: puffTexture(),
    color: "#ffb75e",
    transparent: true,
    opacity: 0.55,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly curve: CatmullRomCurve3;
  readonly length: number;
  private readonly samples: Vector3[];
  private readonly parts: Mesh[] = [];
  private readonly scaffolds: Mesh[] = [];
  /** Màu đủ và màu nhạt của từng công trình. */
  private readonly tints: { full: BufferAttribute; pale: BufferAttribute }[] = [];
  private readonly train;
  private readonly trainPaints = new Set<MeshStandardMaterial>();
  private readonly route: RouteLight;
  private readonly sun = new DirectionalLight();
  private readonly ambient = new HemisphereLight("#ffffff", "#a9b7d8");
  readonly painted = toonMaterial();
  readonly lamps = new MeshStandardMaterial({ color: "#fff3da", emissive: "#ffcf87", emissiveIntensity: 0 });

  constructor(
    private readonly layout: JourneyLayout,
    colors: TrainColors,
    finalLabel: string,
    hasCargo: boolean,
    private readonly templateId: string | null,
    kind = 0,
  ) {
    this.curve = new CatmullRomCurve3(layout.track.map(({ x, z }) => new Vector3(x, 0, z)), false, "centripetal");
    this.curve.arcLengthDivisions = TRACK_SAMPLES;
    this.length = this.curve.getLength();
    this.samples = this.curve.getSpacedPoints(TRACK_SAMPLES);
    this.stops = layout.stations.map((station) => this.nearestStop(station.x, station.z));
    this.train = buildTrain(colors, undefined, undefined, hasCargo, kind, "lod");
    this.cargo = hasCargo ? new Cargo(this.scene, this.painted, this.train[CARGO_CAR]!.group) : null;
    for (const { group } of this.train) {
      this.scene.add(group);
      group.traverse((object) => {
        const paint = object instanceof Mesh ? (object.material as Material) : null;
        if (!(paint instanceof MeshStandardMaterial) || !paint.map || paint.emissiveMap) return;
        paint.emissiveMap = paint.map;
        paint.emissive.set("#ffffff");
        this.trainPaints.add(paint);
      });
    }
    addTrackBed(this.scene, this.curve, this.painted);
    addBufferStop(this.scene, this.curve, this.painted);
    this.grove = new Land(this.scene, layout, (x, z) => this.distanceToTrack(x, z), this).grove;
    this.addStations(colors.body, finalLabel);
    this.addGlow();
    this.route = new RouteLight(this.samples, this.length);
    this.scene.add(this.route.mesh);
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
    this.ambient.color.set(night ? "#a9b4f2" : "#ffffff");
    this.glow.visible = night;
    this.route.mesh.visible = night;
    // Trời tối thì thân tàu sáng nhẹ bằng chính màu sơn, để tàu không chìm vào cảnh.
    for (const paint of this.trainPaints) paint.emissiveIntensity = night ? 0.5 : 0;
  }

  /** Tuần xong thì công trình đủ màu, tuần đang học thì đủ màu nhưng còn giàn giáo, tuần sau thì nhạt. */
  setBuilt(done: readonly boolean[], current: number) {
    this.parts.forEach((part, i) => {
      const isBuilt = done[i] ?? false;
      part.geometry.setAttribute("color", isBuilt || i === current ? this.tints[i]!.full : this.tints[i]!.pale);
      this.scaffolds[i]!.visible = !isBuilt && i === current;
    });
  }

  /** `at` là vị trí đầu tàu trên đường ray, 0 đến 1. */
  placeTrain(at: number) {
    let head = at + STOP_AHEAD / this.length;
    this.route.shineFrom(head);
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
    part.position.y = DECK - 0.04 + lift * 0.7;
    part.rotation.y = turn;
    part.scale.setScalar(LANDMARK.scale * (1 + lift * 0.16));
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
    const materials = new Set<Material>([this.painted]);
    const textures = new Set<Texture>();
    this.scene.traverse((object) => {
      if (object instanceof Sprite) {
        if (object.material.map) textures.add(object.material.map);
        object.material.dispose();
      }
      if (!(object instanceof Mesh)) return;
      (object.geometry as BufferGeometry).dispose();
      const list = Array.isArray(object.material) ? object.material : [object.material as Material];
      for (const mat of list) materials.add(mat);
    });
    for (const material of materials) {
      if (material instanceof MeshStandardMaterial) {
        for (const map of [material.map, material.bumpMap, material.roughnessMap, material.metalnessMap, material.emissiveMap, material.alphaMap]) {
          if (map) textures.add(map);
        }
      } else if (material instanceof MeshToonMaterial) {
        for (const map of [material.map, material.gradientMap]) if (map) textures.add(map);
      } else if (material instanceof MeshBasicMaterial && material.map) {
        textures.add(material.map);
      }
      material.dispose();
    }
    for (const tex of textures) tex.dispose();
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

  private addStations(sign: string, finalLabel: string) {
    const mesh = new MeshBuilder();
    const lights = new MeshBuilder();
    this.layout.stations.forEach((station, index) => {
      const { x, z } = station;
      buildStation(mesh, lights, station, index, this.distanceToTrack(x + 5.2, z - 2.3) > 2.4);
      if (index === this.layout.stations.length - 1) {
        this.addFinish(mesh, sign, station);
        return;
      }
      const builder = new MeshBuilder();
      landmarkFor(this.templateId, index)(builder);
      const part = builder.build(this.painted);
      part.position.set(x + LANDMARK.x, DECK, z + LANDMARK.z);
      this.tints.push(this.tintsOf(part));
      part.geometry.computeBoundingBox();
      const frame = new MeshBuilder();
      buildScaffold(frame, Math.max(1.7, part.geometry.boundingBox!.max.y * 0.8));
      const scaffold = frame.build(this.painted);
      part.add(scaffold, inkOutline(part.geometry));
      this.scaffolds.push(scaffold);
      this.parts.push(part);
      this.scene.add(part);
    });
    const stations = mesh.build(this.painted);
    this.scene.add(stations, inkOutline(stations.geometry), lights.build(this.lamps));
    const last = this.layout.stations.at(-1)!;
    this.scene.add(signFace(finalLabel, sign, new Vector3(last.x + 1.6, 2.35, last.z - 4.33)));
  }

  /** Cổng về đích ở ga cuối, thấp để không che nhãn của hàng ga phía sau. */
  private addFinish(mesh: MeshBuilder, sign: string, { x, z }: { x: number; z: number }) {
    for (const side of [-1, 1]) {
      mesh.block([0.5, 2.5, 0.5], "#f4efe3", [x + 1.6 + side * 2.1, DECK + 1.2, z - 4.6]);
      mesh.box([0.05, 1.1, 0.05], "#33474f", [x + 1.6 + side * 2.1, 3.3, z - 4.6]).box([0.6, 0.36, 0.04], "#e2a93b", [x + 1.92 + side * 2.1, 3.65, z - 4.6]);
    }
    mesh.block([4.5, 1.1, 0.4], sign, [x + 1.6, 2.35, z - 4.6]);
  }

  private tintsOf(part: Mesh) {
    const full = part.geometry.getAttribute("color") as BufferAttribute;
    const pale = full.clone();
    const color = new Color();
    for (let i = 0; i < pale.count; i++) {
      color.fromBufferAttribute(pale, i).lerp(PALE, 0.34);
      pale.setXYZ(i, color.r, color.g, color.b);
    }
    return { full, pale };
  }

  /** Quầng sáng dưới chân đèn, chỉ bật ban đêm. */
  private addGlow() {
    const spots = this.layout.stations.flatMap(({ x, z }) => [[x - 4, z - 2.7, 4], [x + 4, z - 2.7, 4], [x - 2.4, z - 3.2, 5]] as const);
    const glow = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glow, spots.length);
    spots.forEach(([x, z, size], i) => glow.setMatrixAt(i, new Matrix4().makeScale(size, 1, size).setPosition(x, DECK + 0.05, z)));
    this.scene.add(glow);
  }

  private addSun() {
    const reach = 26 + this.layout.rows * 6;
    this.sun.position.set(26, 40, 24);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.5;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 140 });
    this.scene.add(this.sun, this.sun.target, this.ambient);
  }
}
