import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Raycaster,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { MeshBuilder } from "./journey-mesh";
import { buildTrain, type TrainColors } from "./journey-train";
import { stackLabels } from "./label-fit";
import type { StageScene } from "./stage";
import { puffTexture } from "./puff-texture";
import { createContactShadowTexture, microGrainBump } from "./stage-env";

const TRACK_GAP = 7.6;
const TRACK_LENGTH = 110;
const PUFFS = 26;
const PUFF_SECONDS = 1.7;
/** Nửa bề ngang tàu cộng một khoảng trống. */
const EDGE = 2.6;
/** Nửa bề ngang nhãn tên tàu, tính bằng px. */
const LABEL_HALF = 40;
/** Hẹp hơn mức này thì camera chỉ nhìn tàu đang chọn. */
const NARROW = 600;

const DAY = { sky: "#f0d6ad", sun: 3.5, sunColor: "#ffe4be", ambient: 1.85, cityNear: "#7898a8", cityFar: "#b6cad2", lamp: 0 };
const NIGHT = { sky: "#0d1b2a", sun: 0.9, sunColor: "#9db8e8", ambient: 0.72, cityNear: "#1b3042", cityFar: "#142434", lamp: 4.5 };

interface YardTrain {
  group: Group;
  bounds: Box3;
  lights: MeshStandardMaterial;
  beamGround: MeshBasicMaterial;
  beamAdditive: MeshBasicMaterial;
  railGlow: MeshBasicMaterial;
  /** 0 đến 1, tiến dần tới trạng thái đang chọn hoặc đang rê chuột. */
  glow: number;
  steam: number;
  x: number;
}

/** Hai chùm đèn pha vàng ấm loe ra và nhạt dần theo hướng tàu chạy (rõ cả ban ngày lẫn ban đêm). */
function beamTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.filter = "blur(10px)";
  for (const lamp of [92, 164]) {
    const light = context.createLinearGradient(0, 8, 0, 500);
    light.addColorStop(0, "rgba(255,206,72,0.95)");
    light.addColorStop(0.35, "rgba(245,168,28,0.52)");
    light.addColorStop(1, "rgba(245,168,28,0)");
    context.fillStyle = light;
    context.beginPath();
    context.moveTo(lamp - 10, 12);
    context.lineTo(lamp + 10, 12);
    context.lineTo(lamp + 74, 492);
    context.lineTo(lamp - 74, 492);
    context.fill();
  }
  const pool = context.createRadialGradient(128, 120, 12, 128, 160, 140);
  pool.addColorStop(0, "rgba(255,232,140,0.68)");
  pool.addColorStop(1, "rgba(255,200,72,0)");
  context.fillStyle = pool;
  context.fillRect(0, 0, 256, 512);
  return new CanvasTexture(canvas);
}

export interface YardOptions {
  colors: readonly TrainColors[];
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
  private readonly sun = new DirectionalLight();
  private readonly ambient = new HemisphereLight("#ffffff", "#a08c6c");
  private readonly painted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1, bumpMap: microGrainBump(), bumpScale: 0.024 });
  private readonly cityNear = new MeshBasicMaterial({ fog: false });
  private readonly cityFar = new MeshBasicMaterial({ fog: false });
  private readonly lamps = new MeshStandardMaterial({ color: "#fff3da", emissive: "#ffcf87" });
  private readonly headPool = new PointLight("#ffc94d", 26, 22, 1.35);
  private readonly beamMap = beamTexture();
  private readonly contactAoMap = createContactShadowTexture();
  private readonly skyDome = new Sky();
  private readonly sunVec = new Vector3();
  private readonly puffs: Sprite[];
  private readonly view = new Vector3();
  private nightMode = false;
  private selected = 0;
  private hovered = -1;
  private steaming = -1;
  private departedAt = -1;
  private last = 0;
  private free = 1;
  private size = { width: 1, height: 1 };
  private labelSizes: { width: number; height: number }[] = [];

  constructor(private readonly options: YardOptions) {
    this.trains = options.colors.map((colors, index) => this.addTrain(colors, this.trackX(index)));
    this.puffs = this.addPuffs();
    this.addGround();
    this.addCity();
    this.sun.position.set(-30, 34, 30);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.1;
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 40, bottom: -40, near: 1, far: 130 });
    this.headPool.position.set(this.trackX(0), 1.6, 3.6);
    this.skyDome.scale.setScalar(450);
    this.scene.add(this.skyDome, this.sun, this.ambient, this.headPool);
  }

  select(index: number) {
    this.selected = index;
  }

  hover(index: number) {
    this.hovered = index;
  }

  /** Tàu đang chọn lao về phía người xem. */
  depart(now: number) {
    this.departedAt = now;
  }

  /** Tàu nằm dưới con trỏ, hoặc -1. Tọa độ tính theo điểm ảnh trên canvas. */
  pick(x: number, y: number): number {
    const { width, height } = this.size;
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), this.camera);
    let best = -1;
    let nearest = Infinity;
    this.trains.forEach(({ bounds }, index) => {
      const distance = ray.ray.intersectBox(bounds, new Vector3())?.distanceTo(this.camera.position) ?? Infinity;
      if (distance < nearest) [best, nearest] = [index, distance];
    });
    return best;
  }

  setNight(night: boolean) {
    this.nightMode = night;
    const mood = night ? NIGHT : DAY;
    const uniforms = this.skyDome.material.uniforms;
    if (uniforms) {
      uniforms["turbidity"].value = night ? 8.0 : 5.5;
      uniforms["rayleigh"].value = night ? 2.8 : 1.65;
      uniforms["mieCoefficient"].value = night ? 0.006 : 0.005;
      uniforms["mieDirectionalG"].value = night ? 0.84 : 0.82;
      const phi = MathUtils.degToRad(90 - (night ? -7.5 : 16));
      const theta = MathUtils.degToRad(night ? 152 : 148);
      this.sunVec.setFromSphericalCoords(1, phi, theta);
      uniforms["sunPosition"].value.copy(this.sunVec);
    }
    this.scene.background = new Color(mood.sky);
    this.scene.fog = new Fog(night ? 0x0d1b2a : 0xebd3b0, night ? 46 : 52, night ? 145 : 165);
    this.sun.intensity = mood.sun;
    this.sun.color.set(mood.sunColor);
    this.ambient.intensity = mood.ambient;
    this.cityNear.color.set(mood.cityNear);
    this.cityFar.color.set(mood.cityFar);
    this.lamps.emissiveIntensity = mood.lamp;
  }

  resize(width: number, height: number) {
    const canvasLeft = this.options.labels[0]?.parentElement?.getBoundingClientRect().left ?? 0;
    const beforeTicket = this.options.ticket.getBoundingClientRect().left - canvasLeft;
    this.size = { width, height };
    this.labelSizes = this.options.labels.map(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight }));
    this.free = beforeTicket > width / 3 ? beforeTicket : width;
    this.camera.aspect = this.free / height;
    this.camera.setViewOffset(this.free, height, 0, 0, width, height);
    this.view.copy(this.wantedView());
    if (this.free >= NARROW) this.fit = this.fitAll();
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
      train.lights.emissiveIntensity = 0.5 + train.glow * 6.5;
      train.beamGround.opacity = train.glow * (this.nightMode ? 0.45 : 0.78);
      train.beamAdditive.opacity = train.glow * (this.nightMode ? 0.92 : 0.52);
      train.railGlow.opacity = train.glow * 0.92;
      train.group.position.z = train.glow * 1.15;
      if (train.steam > 0) this.steaming = index;
    });
    const activeTrain = this.trains[this.selected];
    if (activeTrain) {
      this.headPool.position.set(activeTrain.x, 1.55, activeTrain.group.position.z + 3.8);
      this.headPool.intensity = (this.nightMode ? 36 : 22) * activeTrain.glow;
    }
    const wanted = this.wantedView();
    this.view.set(
      approach(this.view.x, wanted.x),
      approach(this.view.y, wanted.y),
      approach(this.view.z, wanted.z),
    );
    if (this.departedAt >= 0 && !still) {
      const seconds = (now - this.departedAt) / 1000;
      this.trains[this.selected]!.group.position.z += 22 * seconds * seconds;
      moving ||= seconds < 1.6;
    }
    this.aim();
    this.drawPuffs(now);
    return moving || (this.hovered >= 0 && !still);
  }

  private trackX(index: number) {
    return (index - (this.options.colors.length - 1) / 2) * TRACK_GAP;
  }

  private wantedView() {
    if (this.free < NARROW) return new Vector3(this.trackX(this.selected), 0, 0);
    return new Vector3(this.trackX(this.selected) * 0.12, 0, 0);
  }

  /** Nhìn chếch từ bên trái để thấy cả mũi lẫn thân tàu. */
  private place(x: number, back: number, height: number, look: number, lookHeight: number) {
    this.camera.position.set(x - back * 0.5, height, back * 0.9);
    this.camera.lookAt(x + look, lookHeight, -5);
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
        this.place(0, back, back * 0.27, look, 0.6);
        if (project(-last - EDGE) > -0.98 && project(last + EDGE) < right) return { back, look };
      }
    }
    return { back: 90, look: 3 };
  }

  private aim() {
    const isNarrow = this.free < NARROW;
    if (isNarrow) this.place(this.view.x, 25, 6, 1.5, 1.6);
    else this.place(this.view.x, this.fit.back, this.fit.back * 0.27, this.fit.look, 0.6);
    if (isNarrow) {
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

  private addTrain(colors: TrainColors, x: number): YardTrain {
    const group = new Group();
    let front = 0;
    for (const car of buildTrain(colors, 1, 512)) {
      car.group.position.z = front - car.length / 2;
      front -= car.length + 0.5;
      group.add(car.group);
    }
    const lights = new MeshStandardMaterial({ color: "#fff8e8", emissive: "#ffe09a" });
    const lampGeo = new RoundedBoxGeometry(0.42, 0.14, 0.12, 2, 0.05);
    for (const side of [-1, 1]) {
      const lamp = new Mesh(lampGeo, lights);
      lamp.position.set(side * 0.78, 1.32, -0.45);
      group.add(lamp);
    }

    // Layer A (NormalBlending): rich warm amber headlight cone unmistakable even on bright daylight ballast.
    const beamGround = new MeshBasicMaterial({
      map: this.beamMap,
      color: "#f5a800",
      transparent: true,
      opacity: 0,
      blending: NormalBlending,
      depthWrite: false,
    });
    const poolGround = new Mesh(new PlaneGeometry(5.6, 20), beamGround);
    poolGround.rotation.x = -Math.PI / 2;
    poolGround.position.set(0, 0.24, 9.5);
    group.add(poolGround);

    // Layer B (AdditiveBlending): luminous cinematic core glow in dark mode.
    const beamAdditive = new MeshBasicMaterial({
      map: this.beamMap,
      color: "#fff0b8",
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const poolAdd = new Mesh(new PlaneGeometry(5.2, 20), beamAdditive);
    poolAdd.rotation.x = -Math.PI / 2;
    poolAdd.position.set(0, 0.34, 9.5);
    group.add(poolAdd);

    // Twin illuminated route-path rail strips matching the train livery accent ahead of the nose.
    const railGlow = new MeshBasicMaterial({
      color: colors.line || "#ffcf56",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const railStripGeo = new BoxGeometry(0.18, 0.08, 14);
    for (const side of [-0.75, 0.75]) {
      const strip = new Mesh(railStripGeo, railGlow);
      strip.position.set(side, -0.06, 6.8);
      group.add(strip);
    }

    // Contact AO shadow anchoring the locomotive firmly on the sleepers.
    const aoMat = new MeshBasicMaterial({ map: this.contactAoMap, transparent: true, opacity: 0.56, depthWrite: false });
    const ao = new Mesh(new PlaneGeometry(3.8, 28), aoMat);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(0, -0.04, -12);
    group.add(ao);

    group.position.x = x;
    this.scene.add(group);
    const bounds = new Box3(new Vector3(x - 1.8, 0, -60), new Vector3(x + 1.8, 3.8, 1));
    return { group, bounds, lights, beamGround, beamAdditive, railGlow, glow: 0, steam: 0, x };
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
    const middle = 12 - TRACK_LENGTH / 2;
    mesh.box([200, 0.1, 160], "#cdb892", [0, -0.62, -40]);
    for (let i = 0; i < count; i++) {
      const x = this.trackX(i);
      mesh.box([3.6, 0.2, TRACK_LENGTH], "#8b7c67", [x, -0.5, middle]);
      for (const rail of [-0.75, 0.75]) mesh.box([0.12, 0.16, TRACK_LENGTH], "#c9ced0", [x + rail, -0.2, middle]);
      for (let z = 12; z > 12 - TRACK_LENGTH; z -= 1.1) mesh.box([2.5, 0.12, 0.42], "#6d5d4b", [x, -0.36, z]);
    }
    for (let i = 0; i <= count; i++) {
      const x = this.trackX(i) - TRACK_GAP / 2;
      mesh.box([3.5, 1, TRACK_LENGTH], "#d4c7ac", [x, 0, middle]);
      for (const side of [-1, 1]) mesh.box([0.22, 0.04, TRACK_LENGTH], "#e2a93b", [x + side * 1.4, 0.52, middle]);
      mesh.box([3.95, 0.16, 62], "#e8e6de", [x, 5.6, -44]);
      mesh.box([4.08, 0.14, 62.2], "#2f3742", [x, 5.5, -44]);
      for (let z = -14; z > -75; z -= 9) {
        mesh.box([0.22, 5.2, 0.22], "#39424f", [x, 3, z]);
        lamps.ball(0.22, "#fff3da", [x, 5.3, z + 3]);
      }
    }
    const ground = mesh.build(this.painted);
    this.scene.add(ground, lamps.build(this.lamps));
  }

  private addCity() {
    const nearMesh = new MeshBuilder();
    const farMesh = new MeshBuilder();
    for (let i = 0; i < 42; i++) {
      const tallNear = 7 + ((i * 7919) % 14);
      const wNear = 4 + ((i * 31) % 4);
      nearMesh.box([wNear, tallNear, 4.2], "#ffffff", [-112 + i * 5.6, tallNear / 2, -112 - ((i * 13) % 8)]);
      if (i % 2 === 0) {
        const tallFar = 14 + ((i * 5381) % 20);
        farMesh.box([6.5 + (i % 3) * 1.8, tallFar, 4], "#ffffff", [-122 + i * 6.4, tallFar / 2, -132 - ((i * 7) % 10)]);
      }
    }
    const near = nearMesh.build(this.cityNear);
    const far = farMesh.build(this.cityFar);
    near.castShadow = near.receiveShadow = false;
    far.castShadow = far.receiveShadow = false;
    this.scene.add(far, near);
  }
}
