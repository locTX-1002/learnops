import {
  AdditiveBlending,
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBuilder } from "./journey-mesh";
import { buildTrain, type HeadlightRig, type TrainColors } from "./journey-train";
import { stackLabels } from "./label-fit";
import { puffTexture } from "./puff-texture";
import type { RouteWeek } from "./route-layout";
import type { StageScene } from "./stage";
import { createContactShadowTexture, microGrainBump } from "./stage-env";
import { ROUTE_SIZE, YardRoute } from "./yard-route";

const TRACK_GAP = 7.6;
const TRACK_LENGTH = 118;
/** Đầu ray phía người xem. Sân ga dài hơn mũi tàu để có chỗ cho luồng đèn. */
const TRACK_END = 20;
/** Luồng đèn bắt đầu ngay trước mũi tàu đang chọn. */
const NOSE = 1.2;
const DARK = new Color("#0a1216");
const PUFFS = 26;
const PUFF_SECONDS = 1.7;
/** Nửa bề ngang tàu cộng một khoảng trống. */
const EDGE = 2.6;
/** Nửa bề ngang nhãn tên tàu, tính bằng px. */
const LABEL_HALF = 40;
/** Hẹp hơn mức này thì camera chỉ nhìn tàu đang chọn. */
const NARROW = 600;
/** Dải nút chuyển tàu nằm đè lên đáy cảnh khi tờ vé đứng cạnh, tính bằng px. */
const BUTTON_STRIP = 72;

/** Sân ga lúc rạng đông, cùng giờ với cảnh ga ở trang Hôm nay. */
const DAWN = { fog: "#3b3a4d", sun: 1.15, ambient: 1.1, cityNear: "#1d2a40", cityFar: "#6d5b74" };

/** Trời xanh thẫm ngả dần sang hồng cam ở chân trời, đường chân trời nằm khoảng một phần ba khung hình. */
function dawnSky(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 256;
  const pen = canvas.getContext("2d")!;
  const shade = pen.createLinearGradient(0, 0, 0, 256);
  for (const [stop, color] of [[0, "#22456b"], [0.12, "#6b6d92"], [0.24, "#d99a80"], [0.32, "#3b3a4d"]] as const) shade.addColorStop(stop, color);
  pen.fillStyle = shade;
  pen.fillRect(0, 0, 4, 256);
  const sky = new CanvasTexture(canvas);
  sky.colorSpace = SRGBColorSpace;
  return sky;
}

interface YardTrain {
  group: Group;
  bounds: Box3;
  lights: MeshStandardMaterial | null;
  headlights: HeadlightRig;
  beamGroundMesh: Mesh;
  beamAddMesh: Mesh;
  beamGround: MeshBasicMaterial;
  beamAdditive: MeshBasicMaterial;
  /** 0 đến 1, tiến dần tới trạng thái đang chọn hoặc đang rê chuột. */
  glow: number;
  steam: number;
  x: number;
}

/** Chùm đèn pha vàng ấm loe ra và nhạt dần theo hướng tàu chạy (1 bóng cho tàu địa phương, 2 bóng cho các tàu còn lại). */
function beamTexture(single = false): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.filter = "blur(10px)";
  const lamps = single ? [128] : [92, 164];
  for (const lamp of lamps) {
    const light = context.createLinearGradient(0, 8, 0, 500);
    light.addColorStop(0, "rgba(255,206,72,0.95)");
    light.addColorStop(0.35, "rgba(245,168,28,0.52)");
    light.addColorStop(1, "rgba(245,168,28,0)");
    context.fillStyle = light;
    context.beginPath();
    context.moveTo(lamp - (single ? 14 : 10), 12);
    context.lineTo(lamp + (single ? 14 : 10), 12);
    context.lineTo(lamp + (single ? 88 : 74), 492);
    context.lineTo(lamp - (single ? 88 : 74), 492);
    context.fill();
  }
  const pool = context.createRadialGradient(128, 120, 12, 128, 160, 140);
  pool.addColorStop(0, "rgba(255,232,140,0.68)");
  pool.addColorStop(1, "rgba(255,200,72,0)");
  context.fillStyle = pool;
  context.fillRect(0, 0, 256, 512);
  return new CanvasTexture(canvas);
}

/** Chỗ đứng và điểm nhìn của camera. */
interface Pose {
  position: Vector3;
  target: Vector3;
}

export interface YardState {
  selected: number;
  /** Đang đứng trước mũi tàu xem lộ trình, hay đang nhìn cả ga. */
  isFocused: boolean;
  /** Tuần đang mở, -1 là chưa mở tuần nào. */
  week: number;
  /** Các tuần của tàu đang chọn. */
  weeks: readonly RouteWeek[];
}

export interface YardOptions {
  colors: readonly TrainColors[];
  /** Loại tàu 0..5 ứng với từng ray. */
  kinds?: readonly number[];
  /** Nút tên tàu, đặt ngay dưới mũi tàu ở màn rộng. */
  labels: HTMLElement[];
  /** Tờ vé che bên phải cảnh. */
  ticket: HTMLElement;
}

export class YardScene implements StageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(32, 1, 0.5, 260);
  private fit = { back: 40, look: 3 };
  private readonly trains: YardTrain[];
  private readonly sun = new DirectionalLight("#a9bdf0");
  private readonly ambient = new HemisphereLight("#8d9ddb", "#4a352c");
  private readonly painted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1, bumpMap: microGrainBump(), bumpScale: 0.024 });
  private readonly cityNear = new MeshBasicMaterial({ fog: false });
  private readonly cityFar = new MeshBasicMaterial({ fog: false });
  private readonly windows = new MeshBasicMaterial({ fog: false, color: "#ffd59a" });
  private readonly lamps = new MeshStandardMaterial({ color: "#fff3da", emissive: "#ffcf87", emissiveIntensity: 4.5 });
  private readonly headPool = new PointLight("#ffc94d", 26, 22, 1.35);
  private readonly beamMap = beamTexture(false);
  private readonly singleBeamMap = beamTexture(true);
  private readonly contactAoMap = createContactShadowTexture();
  private readonly puffs: Sprite[];
  private readonly route = new YardRoute(this.scene);
  private readonly view: Pose = { position: new Vector3(), target: new Vector3() };
  /** 0 là nhà ga sáng bình thường, 1 là tối hẳn để nổi luồng đèn. */
  private dim = 0;
  /** Đã kéo sàn đi bao xa. */
  private slide = 0;
  private isFocused = false;
  private shown = "";
  private selected = 0;
  private hovered = -1;
  private steaming = -1;
  private departedAt = -1;
  private last = 0;
  private free = 1;
  private size = { width: 1, height: 1 };
  private labelSizes: { width: number; height: number }[] = [];

  constructor(private readonly options: YardOptions) {
    this.trains = options.colors.map((colors, index) => this.addTrain(colors, this.trackX(index), options.kinds?.[index] ?? index));
    this.puffs = this.addPuffs();
    this.addGround();
    this.addCity();
    this.sun.position.set(-30, 34, 30);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.1;
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 40, bottom: -40, near: 1, far: 130 });
    this.headPool.position.set(this.trackX(0), 1.6, 3.6);
    this.scene.background = dawnSky();
    this.scene.add(this.sun, this.ambient, this.headPool);
  }

  show({ selected, isFocused, week, weeks }: YardState) {
    // Trang vẽ lại thì gọi vào đây nhiều lần, nên chỉ chiếu lại khi đổi tàu, đổi tiến độ hoặc vừa lại gần.
    const next = JSON.stringify([selected, weeks]);
    if (next !== this.shown || (isFocused && !this.isFocused)) {
      const originZ = this.trains[selected]?.headlights.beamOrigin[2] ?? 0;
      this.route.show(weeks, this.trackX(selected), NOSE + originZ);
      this.slide = 0;
    }
    this.shown = next;
    this.selected = selected;
    this.isFocused = isFocused;
    this.route.choose(week);
  }

  /** Số tuần đèn đã chiếu tới. */
  get lit(): number {
    return this.isLit ? this.route.lit : 0;
  }

  /** Màn hẹp chỉ vừa một tàu, nên luôn đứng trước mũi tàu. */
  private get isLit(): boolean {
    return this.isFocused || this.free < NARROW;
  }

  /** Tuần nằm dưới con trỏ, hoặc -1. */
  pickWeek(x: number, y: number): number {
    return this.isLit ? this.route.pick(this.rayAt(x, y)) : -1;
  }

  pointWeek(week: number) {
    this.route.point(week);
  }

  /** Kéo sàn theo tay để xem tuần gần hoặc xa hơn. */
  slideBy(pixels: number) {
    if (this.isLit) this.slide = Math.max(-3, Math.min(6, this.slide - pixels * 0.03));
  }

  hover(index: number) {
    this.hovered = index;
  }

  /** Tàu đang chọn lao về phía người xem. */
  depart(now: number) {
    this.departedAt = now;
  }

  /** Đưa đoàn tàu về lại sân ga nếu lệnh bắt đầu khóa lỗi. */
  resetDepart() {
    this.departedAt = -1;
    this.trains.forEach((train) => {
      train.group.position.z = train.glow * 1.1;
    });
  }

  /** Tàu nằm dưới con trỏ, hoặc -1. Tọa độ tính theo điểm ảnh trên canvas. */
  pick(x: number, y: number): number {
    const ray = this.rayAt(x, y);
    let best = -1;
    let nearest = Infinity;
    this.trains.forEach(({ bounds }, index) => {
      const distance = ray.ray.intersectBox(bounds, new Vector3())?.distanceTo(this.camera.position) ?? Infinity;
      if (distance < nearest) [best, nearest] = [index, distance];
    });
    return best;
  }

  private rayAt(x: number, y: number): Raycaster {
    const { width, height } = this.size;
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), this.camera);
    return ray;
  }

  /** Sân ga chỉ có một giờ trong ngày, nên nền sáng hay tối của trang không đổi cảnh. */
  setNight() {
    this.scene.environmentIntensity = 0.2;
    this.applyLight();
  }

  /** Nhà ga tối dần khi đèn tàu chiếu lộ trình. */
  private applyLight() {
    this.scene.backgroundIntensity = 1 - 0.8 * this.dim;
    this.scene.fog = new Fog(new Color(DAWN.fog).lerp(DARK, this.dim * 0.8), 40, 130);
    this.sun.intensity = DAWN.sun * (1 - 0.7 * this.dim);
    this.ambient.intensity = DAWN.ambient * (1 - 0.6 * this.dim);
    this.cityNear.color.set(DAWN.cityNear).lerp(DARK, this.dim * 0.72);
    this.cityFar.color.set(DAWN.cityFar).lerp(DARK, this.dim * 0.78);
  }

  resize(width: number, height: number) {
    const canvasLeft = this.options.labels[0]?.parentElement?.getBoundingClientRect().left ?? 0;
    const beforeTicket = this.options.ticket.getBoundingClientRect().left - canvasLeft;
    this.size = { width, height };
    this.labelSizes = this.options.labels.map(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight }));
    this.free = beforeTicket > width / 3 ? beforeTicket : width;
    this.camera.aspect = this.free / height;
    this.camera.setViewOffset(this.free, height, 0, 0, width, height);
    if (this.free >= NARROW) this.fit = this.fitAll();
    const { position, target } = this.wantedView();
    this.view.position.copy(position);
    this.view.target.copy(target);
    this.aim();
  }

  frame(now: number, still: boolean): boolean {
    const step = still ? 1 : Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const ease = still ? 1 : 1 - Math.exp(-step * 5);
    let moving = false;
    const approach = (value: number, goal: number) => {
      const next = value + (goal - value) * ease;
      if (Math.abs(goal - next) < 0.004) return goal;
      moving = true;
      return next;
    };
    this.trains.forEach((train, index) => {
      train.glow = approach(train.glow, index === this.selected ? 1 : index === this.hovered ? 0.72 : 0);
      train.steam = approach(train.steam, index === this.hovered && !still ? 1 : 0);
      if (train.lights) train.lights.emissiveIntensity = 0.8 + train.glow * 5.2;
      const yardFade = 1 - this.dim;
      const groundOp = train.glow * 0.45 * yardFade;
      const addOp = train.glow * 0.92 * yardFade;
      train.beamGround.opacity = groundOp;
      train.beamAdditive.opacity = addOp;
      train.beamGroundMesh.visible = groundOp > 0.005;
      train.beamAddMesh.visible = addOp > 0.005;
      train.group.position.z = train.glow * 1.1;
      if (train.steam > 0) this.steaming = index;
    });
    const activeTrain = this.trains[this.selected];
    if (activeTrain) {
      const [bx, by, bz] = activeTrain.headlights.beamOrigin;
      this.headPool.position.set(activeTrain.x + bx, by + 0.15, activeTrain.group.position.z + bz + 3.8);
      this.headPool.intensity = 36 * activeTrain.glow * (1 - this.dim * 0.5);
    }
    const wanted = this.wantedView();
    for (const part of ["position", "target"] as const) {
      const [nowPos, goal] = [this.view[part], wanted[part]];
      nowPos.set(approach(nowPos.x, goal.x), approach(nowPos.y, goal.y), approach(nowPos.z, goal.z));
    }
    this.dim = approach(this.dim, this.isLit ? 1 : 0);
    this.applyLight();
    let light = this.dim;
    if (this.departedAt >= 0 && !still) {
      const seconds = (now - this.departedAt) / 1000;
      this.trains[this.selected]!.group.position.z += 22 * seconds * seconds;
      light *= Math.max(0, 1 - seconds * 2);
      moving ||= seconds < 1.6;
    }
    if (this.route.frame(step, light, still)) moving = true;
    this.aim();
    this.drawPuffs(now);
    return moving || (this.hovered >= 0 && !still);
  }

  private trackX(index: number) {
    return (index - (this.options.colors.length - 1) / 2) * TRACK_GAP;
  }

  private wantedView(): Pose {
    const x = this.trackX(this.selected);
    if (!this.isLit) return this.yardPose(x * 0.12, this.fit.back, this.fit.look);
    // Đứng trước mũi tàu nhìn xuống, lùi vừa đủ để luồng đèn lọt trọn bề ngang.
    const slope = Math.tan((this.camera.fov * Math.PI) / 360);
    const strip = this.free < this.size.width ? Math.min(0.3, BUTTON_STRIP / this.size.height) : 0;
    const back = Math.max(26.5 / (1 - strip), (ROUTE_SIZE.wide * 0.6) / (slope * (this.free / this.size.height)));
    // Nhìn lệch về phía xa để cả lộ trình nằm trên dải nút, chữ tuần cuối không bị che.
    const target = new Vector3(x, 0.6, NOSE + 5.4 + this.slide + (strip * back * slope) / 0.7);
    return { position: target.clone().add(new Vector3(back * 0.05, back * 0.7, back * 0.71)), target };
  }

  /** Nhìn chếch từ bên trái để thấy cả mũi lẫn thân tàu. */
  private yardPose(x: number, back: number, look: number): Pose {
    return { position: new Vector3(x - back * 0.5, back * 0.27, back * 0.9), target: new Vector3(x + look, 0.6, -5) };
  }

  private place({ position, target }: Pose) {
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }

  /** Tìm chỗ đứng gần nhất mà mũi tàu đầu và tàu cuối đều nằm gọn trong khung. */
  private fitAll() {
    const last = this.trackX(this.options.colors.length - 1);
    const project = (x: number) => new Vector3(x, 0, 2).project(this.camera).x;
    // Phần khung không bị vé che, đổi sang tọa độ chiếu của cả canvas.
    const right = ((this.free - LABEL_HALF) / this.size.width) * 2 - 1;
    for (let back = 24; back < 90; back += 1.5) {
      for (let look = -4; look <= 10; look += 0.5) {
        this.place(this.yardPose(0, back, look));
        if (project(-last - EDGE) > -0.98 && project(last + EDGE) < right) return { back, look };
      }
    }
    return { back: 90, look: 3 };
  }

  private aim() {
    this.place(this.view);
    // Lúc chiếu lộ trình, CSS xếp tên tàu thành một hàng ở mép trên để không đè lên luồng đèn.
    const row = this.options.labels[0]?.parentElement;
    if (row) row.dataset.row = String(this.isLit);
    if (this.isLit) {
      for (const label of this.options.labels) label.style.transform = "";
      return;
    }
    const spots = this.options.labels.map((_, index) => {
      const { x, y } = new Vector3(this.trackX(index), -0.3, 1.6).project(this.camera);
      // Tọa độ chiếu tính theo cả canvas vì camera đã chừa chỗ cho tờ vé.
      const half = this.labelSizes[index]!.width / 2;
      const center = Math.max(half + 8, Math.min(this.free - half - 8, ((x + 1) / 2) * this.size.width));
      return { center, left: center - half, top: ((1 - y) / 2) * this.size.height, ...this.labelSizes[index]! };
    });
    stackLabels(spots).forEach((top, index) => {
      this.options.labels[index]!.style.transform = `translate(${spots[index]!.center.toFixed(1)}px, ${top.toFixed(1)}px) translateX(-50%)`;
    });
  }

  private addTrain(colors: TrainColors, x: number, kind: number): YardTrain {
    const group = new Group();
    const cars = buildTrain(colors, 1, 512, false, kind, "full");
    let front = 0;
    for (const car of cars) {
      car.group.position.z = front - car.length / 2;
      front -= car.length + 0.5;
      group.add(car.group);
    }
    // Ở sân ga các tàu đỗ thẳng hàng: gộp hình học cùng vật liệu trong 1 đoàn tàu để cắt draw call xuống dưới 90.
    group.updateMatrixWorld(true);
    const byMat = new Map<unknown, { mat: Mesh["material"]; geos: BufferGeometry[] }>();
    const toRemove: Mesh[] = [];
    group.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const mat = obj.material;
      const key = mat;
      let bucket = byMat.get(key);
      if (!bucket) {
        bucket = { mat, geos: [] };
        byMat.set(key, bucket);
      }
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      bucket.geos.push(g.index ? g.toNonIndexed() : g);
      toRemove.push(obj);
    });
    for (const m of toRemove) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    for (const { mat, geos } of byMat.values()) {
      if (geos.length === 0) continue;
      // Chỉ giữ thuộc tính chung giữa các hình học cần gộp.
      const attrNames = Object.keys(geos[0]!.attributes).filter((k) => geos.every((g) => k in g.attributes));
      for (const g of geos) {
        for (const k of Object.keys(g.attributes)) if (!attrNames.includes(k)) g.deleteAttribute(k);
      }
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new Mesh(merged, mat);
      // Chỉ thân vỏ chính & khung gầm đổ bóng (kính, đèn, chữ, chi tiết chrome mảnh bỏ castShadow để giảm draw call).
      const std = mat as MeshStandardMaterial;
      const isMinorAccent =
        std.emissiveIntensity > 1.5 ||
        std.metalness > 0.8 ||
        (std.roughness < 0.15 && std.color.r < 0.3);
      mesh.castShadow = !isMinorAccent;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const lead = cars[0]!;
    const headlights: HeadlightRig = lead.headlights ?? {
      lamps: [[-0.78, 1.32, -0.45], [0.78, 1.32, -0.45]],
      beamOrigin: [0, 1.32, -0.45],
    };
    const beamZ = headlights.beamOrigin[2] + 9.95;
    const beamTex = headlights.lamps.length === 1 ? this.singleBeamMap : this.beamMap;

    // Chùm đèn 2 lớp: nền vàng ấm đọc rõ ban ngày + lõi cộng sáng ban đêm.
    const beamGround = new MeshBasicMaterial({
      map: beamTex,
      color: "#f5a800",
      transparent: true,
      opacity: 0,
      blending: NormalBlending,
      depthWrite: false,
    });
    const beamGroundMesh = new Mesh(new PlaneGeometry(5.6, 20), beamGround);
    beamGroundMesh.rotation.x = -Math.PI / 2;
    beamGroundMesh.position.set(0, 0.24, beamZ);
    beamGroundMesh.visible = false;
    group.add(beamGroundMesh);

    const beamAdditive = new MeshBasicMaterial({
      map: beamTex,
      color: "#fff0b8",
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const beamAddMesh = new Mesh(new PlaneGeometry(5.2, 20), beamAdditive);
    beamAddMesh.rotation.x = -Math.PI / 2;
    beamAddMesh.position.set(0, 0.34, beamZ);
    beamAddMesh.visible = false;
    group.add(beamAddMesh);

    // Contact AO shadow anchoring the locomotive firmly on the sleepers.
    const totalLen = Math.max(18, Math.abs(front));
    const aoMat = new MeshBasicMaterial({ map: this.contactAoMap, transparent: true, opacity: 0.56, depthWrite: false });
    const ao = new Mesh(new PlaneGeometry(3.8, totalLen * 0.85), aoMat);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(0, -0.04, -totalLen * 0.42);
    group.add(ao);

    group.position.x = x;
    this.scene.add(group);
    const bounds = new Box3(new Vector3(x - 1.85, 0, -totalLen), new Vector3(x + 1.85, 4.2, 1));
    return { group, bounds, lights: lead.lampMaterial ?? null, headlights, beamGroundMesh, beamAddMesh, beamGround, beamAdditive, glow: 0, steam: 0, x };
  }

  private addPuffs(): Sprite[] {
    const map = puffTexture();
    return Array.from({ length: PUFFS }, () => {
      const puff = new Sprite(new SpriteMaterial({ map, transparent: true, opacity: 0, depthWrite: false }));
      puff.visible = false;
      this.scene.add(puff);
      return puff;
    });
  }

  /** Khói xả hai bên gầm và trên nóc tàu đang được rê chuột. */
  private drawPuffs(now: number) {
    const train = this.trains[this.steaming];
    this.puffs.forEach((puff, i) => {
      const age = (now / 1000 / PUFF_SECONDS + i / PUFFS) % 1;
      puff.visible = train !== undefined && train.steam > 0.02;
      if (!puff.visible || !train) return;
      const kind = i % 3;
      const side = kind === 0 ? -1 : 1;
      const x = kind === 2 ? 0 : side * (1.7 + age * 2.4);
      const y = kind === 2 ? 3.7 + age * 3.2 : 0.7 + age * 1.3;
      puff.position.set(train.group.position.x + x, y, train.group.position.z - 2.5 - (i % 5) * 0.8);
      puff.scale.setScalar(0.8 + age * 2.6);
      puff.material.opacity = train.steam * 0.7 * Math.sin(Math.PI * age);
    });
  }

  private addGround() {
    const count = this.options.colors.length;
    const mesh = new MeshBuilder();
    const lamps = new MeshBuilder();
    const middle = TRACK_END - TRACK_LENGTH / 2;
    mesh.box([1200, 0.1, 260], "#262b31", [0, -0.62, 10]);
    for (let i = 0; i < count; i++) {
      const x = this.trackX(i);
      mesh.box([3.6, 0.2, TRACK_LENGTH], "#4a4641", [x, -0.5, middle]);
      for (const rail of [-0.75, 0.75]) mesh.box([0.12, 0.16, TRACK_LENGTH], "#c9ced0", [x + rail, -0.2, middle]);
      for (let z = TRACK_END; z > TRACK_END - TRACK_LENGTH; z -= 1.1) mesh.box([2.5, 0.12, 0.42], "#6a645c", [x, -0.36, z]);
    }
    for (let i = 0; i <= count; i++) {
      const x = this.trackX(i) - TRACK_GAP / 2;
      mesh.box([3.5, 1, TRACK_LENGTH], "#5b6269", [x, 0, middle]);
      for (const side of [-1, 1]) mesh.box([0.22, 0.04, TRACK_LENGTH], "#e2a93b", [x + side * 1.4, 0.52, middle]);
      mesh.box([3.95, 0.16, 62], "#3a414b", [x, 5.6, -44]);
      mesh.box([4.08, 0.14, 62.2], "#2f3742", [x, 5.5, -44]);
      for (let z = -14; z > -75; z -= 9) {
        mesh.box([0.22, 5.2, 0.22], "#39424f", [x, 3, z]);
      }
      for (const side of [-1, 1]) lamps.box([0.14, 0.06, 60], "#fff3da", [x + side * 0.9, 5.4, -44]);
    }
    const ground = mesh.build(this.painted);
    this.scene.add(ground, lamps.build(this.lamps));
  }

  private addCity() {
    const nearMesh = new MeshBuilder();
    const farMesh = new MeshBuilder();
    const windows = new MeshBuilder();
    for (let i = 0; i < 42; i++) {
      const tallNear = 7 + ((i * 7919) % 14);
      const wNear = 4 + ((i * 31) % 4);
      nearMesh.box([wNear, tallNear, 4.2], "#ffffff", [-112 + i * 5.6, tallNear / 2, -112 - ((i * 13) % 8)]);
      for (let k = 0; k < 7; k++) {
        const pick = (i * 97 + k * 53) % 29;
        const height = 1.4 + ((pick * 3) % Math.floor(tallNear - 2));
        windows.box([0.42, 0.55, 0.1], "#ffffff", [-112 + i * 5.6 - wNear / 2 + 0.7 + (pick % (wNear - 1)), height, -109.8 - ((i * 13) % 8)]);
      }
      if (i % 2 === 0) {
        const tallFar = 14 + ((i * 5381) % 20);
        farMesh.box([6.5 + (i % 3) * 1.8, tallFar, 4], "#ffffff", [-122 + i * 6.4, tallFar / 2, -132 - ((i * 7) % 10)]);
      }
    }
    const near = nearMesh.build(this.cityNear);
    const far = farMesh.build(this.cityFar);
    near.castShadow = near.receiveShadow = false;
    far.castShadow = far.receiveShadow = false;
    const lit = windows.build(this.windows);
    lit.castShadow = lit.receiveShadow = false;
    this.scene.add(far, near, lit);
  }
}
