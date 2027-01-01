import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { getScenario, STATIONS, type ScenarioId, type StationId, type ToneKind } from "./http-microscope-data";
import { buildDuskLand } from "@/features/journey/dusk-land";

export type SceneFlightPhase = "idle" | "sending" | "returning" | "done";

export interface HttpMicroscopeSceneOptions {
  canvas: HTMLCanvasElement;
  labels: Record<StationId, string>;
  initialStation: StationId;
  initialScenario: ScenarioId;
  onStationClick: (stationId: StationId) => void;
  onPhaseChange?: (phase: SceneFlightPhase, stationId: StationId) => void;
  onUnavailable: () => void;
}

export interface HttpMicroscopeSceneHandle {
  setSelectedStation: (stationId: StationId) => void;
  setHoveredStation: (stationId: StationId | null) => void;
  setScenario: (scenarioId: ScenarioId, autoPlay?: boolean) => void;
  fire: (scenarioId: ScenarioId) => void;
  reset: () => void;
  resetCamera: () => void;
  updateLabels: (labels: Record<StationId, string>) => void;
  celebrateStation: (stationId: StationId) => void;
  shakeStation: (stationId: StationId) => void;
  stop: () => void;
}

interface ThemePalette {
  sky: string;
  fog: string;
  sun: number;
  sunColor: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  meadow: string;
  earth: string;
  ballast: string;
  sleeper: string;
  rail: string;
  windowGlow: string;
  lantern: string;
  labelBg: string;
  labelBorder: string;
  labelInk: string;
}

const DAY_THEME: ThemePalette = {
  sky: "#8f86b0",
  fog: "#8f86b0",
  sun: 3.1,
  sunColor: "#ffd2a8",
  hemiSky: "#b9c0f2",
  hemiGround: "#5a4a48",
  hemiIntensity: 1.6,
  meadow: "#5f9a4a",
  earth: "#6b5140",
  ballast: "#857b88",
  sleeper: "#6e4a35",
  rail: "#c3c8d8",
  windowGlow: "#ffe6a8",
  lantern: "#fff4cf",
  labelBg: "rgba(255, 255, 255, 0.96)",
  labelBorder: "#64726b",
  labelInk: "#1b1d1c",
};

const NIGHT_THEME: ThemePalette = {
  sky: "#8f86b0",
  fog: "#8f86b0",
  sun: 1.9,
  sunColor: "#ffd2a8",
  hemiSky: "#b9c0f2",
  hemiGround: "#5a4a48",
  hemiIntensity: 1.2,
  meadow: "#5f9a4a",
  earth: "#6b5140",
  ballast: "#857b88",
  sleeper: "#6e4a35",
  rail: "#c3c8d8",
  windowGlow: "#ffe09a",
  lantern: "#ffc93d",
  labelBg: "rgba(35, 38, 39, 0.96)",
  labelBorder: "#6c7270",
  labelInk: "#f4f2ec",
};

const TONE_HEX: Record<ToneKind | "request", string> = {
  request: "#f5b700",
  good: "#0f9f79",
  amber: "#d97706",
  bad: "#d11a5a",
  accent: "#d99b00",
};

const PARTICLE_COUNT = 22;
const PARTICLE_DURATION = 1.05;
const SHOCKWAVE_DURATION = 0.72;
const SHAKE_DURATION = 0.45;
const DRAG_CLICK_LIMIT_PX = 6;

interface StationVisual {
  id: StationId;
  root: Group;
  liftGroup: Group;
  hitbox: Mesh;
  baseRingMat: MeshBasicMaterial;
  accentMat: MeshStandardMaterial;
  labelSprite: Sprite;
  labelMat: SpriteMaterial;
  position: Vector3;
  hoverAmount: number;
  shakeStart: number;
}

const labelHeight = (id: StationId) => (id === "api" ? 4.18 : 3.32);

interface BurstParticle {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  vel: Vector3;
  active: boolean;
  age: number;
}

const LABEL_FONT = "800 36px 'Be Vietnam Pro', system-ui, sans-serif";
const LABEL_SIZE = { width: 3.4, height: 0.85 };
/** Chữ trên nhãn cao từng này khi nhãn chưa phóng, tính theo đơn vị của cảnh. */
const LABEL_TEXT_HEIGHT = (36 / 96) * LABEL_SIZE.height;
const SMALLEST_LABEL_PX = 12;

function drawLabelCanvas(text: string, palette: ThemePalette, selected: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.font = LABEL_FONT;
  const padY = 12;
  // Viên nhãn vừa khít chữ, để màn hẹp phóng to lên mà không chạm nhãn bên cạnh.
  const padX = Math.max(14, (canvas.width - ctx.measureText(text).width - 64) / 2);
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = h / 2;

  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.arcTo(padX + w, padY, padX + w, padY + r, r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.arcTo(padX + w, padY + h, padX + w - r, padY + h, r);
  ctx.lineTo(padX + r, padY + h);
  ctx.arcTo(padX, padY + h, padX, padY + h - r, r);
  ctx.lineTo(padX, padY + r);
  ctx.arcTo(padX, padY, padX + r, padY, r);
  ctx.closePath();

  ctx.fillStyle = palette.labelBg;
  ctx.fill();
  ctx.lineWidth = selected ? 7 : 4.5;
  ctx.strokeStyle = selected ? "#d99b00" : palette.labelBorder;
  ctx.stroke();

  ctx.fillStyle = palette.labelInk;
  ctx.font = LABEL_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1, w - 34);
  return canvas;
}

function createScreenTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#17191a";
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = "#262a2b";
  ctx.fillRect(0, 0, 256, 28);

  const dots = ["#f43f5e", "#f59e0b", "#10b981"];
  dots.forEach((dot, idx) => {
    ctx.beginPath();
    ctx.fillStyle = dot;
    ctx.arc(16 + idx * 14, 14, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#3a4041";
  ctx.fillRect(66, 7, 174, 14);
  ctx.fillStyle = "#ffc93d";
  ctx.font = "700 18px 'JetBrains Mono', monospace";
  ctx.fillText("POST /api/items", 18, 60);

  ctx.fillStyle = "#5fe0c4";
  ctx.fillRect(18, 78, 128, 10);
  ctx.fillStyle = "#f5b700";
  ctx.fillRect(18, 98, 180, 10);
  ctx.fillStyle = "#fbbf24";
  ctx.fillRect(18, 118, 96, 10);

  return new CanvasTexture(canvas);
}

function createStripedBarrierTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f8f6f2";
  ctx.fillRect(0, 0, 256, 32);
  ctx.fillStyle = "#c81e4a";
  for (let x = -32; x < 288; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x + 8, 32);
    ctx.lineTo(x - 16, 32);
    ctx.closePath();
    ctx.fill();
  }
  return new CanvasTexture(canvas);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function disposeObjectTree(scene: Scene) {
  const geometries = new Set<Mesh["geometry"]>();
  const materials = new Set<Material>();

  scene.traverse((obj) => {
    if (obj instanceof Sprite) {
      materials.add(obj.material);
      return;
    }
    if (obj instanceof Mesh) {
      geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) materials.add(m);
      } else {
        materials.add(obj.material);
      }
    }
  });

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) {
    if (mat instanceof MeshStandardMaterial || mat instanceof MeshBasicMaterial || mat instanceof SpriteMaterial) {
      mat.map?.dispose();
    }
    mat.dispose();
  }
}

function buildOffsetRailCurve(baseCurve: CatmullRomCurve3, offset: number, samples = 48): CatmullRomCurve3 {
  const points: Vector3[] = [];
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = baseCurve.getPointAt(t);
    const tangent = baseCurve.getTangentAt(t).normalize();
    const right = new Vector3().crossVectors(tangent, up).normalize();
    points.push(p.clone().addScaledVector(right, offset));
  }
  return new CatmullRomCurve3(points);
}

export function startHttpMicroscopeScene(options: HttpMicroscopeSceneOptions): HttpMicroscopeSceneHandle {
  const { canvas, onStationClick, onPhaseChange, onUnavailable } = options;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    });
  } catch {
    onUnavailable();
    return noopHandle();
  }

  const gl = renderer.getContext();
  if (!gl || gl.isContextLost()) {
    renderer.dispose();
    onUnavailable();
    return noopHandle();
  }

  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const fog = new Fog(DAY_THEME.fog, 34, 120);
  scene.fog = fog;
  scene.background = new Color(DAY_THEME.sky);

  const camera = new PerspectiveCamera(34, 1, 0.5, 120);
  const sun = new DirectionalLight(DAY_THEME.sunColor, DAY_THEME.sun);
  sun.position.set(11, 18, 13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 48;
  sun.shadow.camera.left = -15;
  sun.shadow.camera.right = 15;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const hemi = new HemisphereLight(DAY_THEME.hemiSky, DAY_THEME.hemiGround, DAY_THEME.hemiIntensity);
  scene.add(hemi);

  const root = document.documentElement;
  const abort = new AbortController();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");

  let currentNight = false;
  let currentLabels = { ...options.labels };
  let selectedStation: StationId = options.initialStation;
  let hoveredStation: StationId | null = null;
  let currentScenarioId: ScenarioId = options.initialScenario;

  const isStill = () => reducedMotion.matches || root.dataset.motion === "off";
  const isNight = () => root.dataset.theme === "dark" || (root.dataset.theme !== "light" && systemDark.matches);

  // Curved steel railway track spanning the 4 stations
  const trackCurve = new CatmullRomCurve3([
    new Vector3(-9.0, 0.22, 1.35),
    new Vector3(-3.0, 0.22, -1.05),
    new Vector3(3.0, 0.22, -1.05),
    new Vector3(9.0, 0.22, 1.35),
  ]);

  // Diorama island platform
  const meadowMat = new MeshStandardMaterial({ color: DAY_THEME.meadow, roughness: 0.92 });
  const earthMat = new MeshStandardMaterial({ color: DAY_THEME.earth, roughness: 0.95 });
  const ballastMat = new MeshStandardMaterial({ color: DAY_THEME.ballast, roughness: 0.96 });
  const sleeperMat = new MeshStandardMaterial({ color: DAY_THEME.sleeper, roughness: 0.88 });
  const railMat = new MeshStandardMaterial({ color: DAY_THEME.rail, metalness: 0.72, roughness: 0.35 });
  const windowGlowMat = new MeshStandardMaterial({
    color: DAY_THEME.windowGlow,
    emissive: new Color(DAY_THEME.windowGlow),
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });
  const lanternMat = new MeshStandardMaterial({
    color: DAY_THEME.lantern,
    emissive: new Color(DAY_THEME.lantern),
    emissiveIntensity: 0.4,
    roughness: 0.25,
  });

  // Bãi ga nằm giữa đồng, viền đất quanh mép.
  const islandBase = new Mesh(new BoxGeometry(23.6, 0.3, 10.7), earthMat);
  islandBase.position.set(0, -0.2, -0.6);
  islandBase.receiveShadow = true;
  const land = buildDuskLand(-0.3, () => {
    if (!disposed) requestFrame();
  });
  scene.add(islandBase, land.group);

  const islandTop = new Mesh(new BoxGeometry(23.0, 0.16, 10.1), meadowMat);
  islandTop.position.set(0, -0.02, -0.6);
  islandTop.receiveShadow = true;
  scene.add(islandTop);

  // Subtle ballast bed along the curve
  const ballastBed = new Mesh(new TubeGeometry(trackCurve, 64, 0.92, 6, false), ballastMat);
  ballastBed.scale.set(1, 0.14, 1);
  ballastBed.position.y = 0.04;
  ballastBed.receiveShadow = true;
  scene.add(ballastBed);

  // Dual steel rails
  for (const offset of [-0.42, 0.42]) {
    const railCurve = buildOffsetRailCurve(trackCurve, offset);
    const rail = new Mesh(new TubeGeometry(railCurve, 64, 0.055, 8, false), railMat);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  // Wooden sleepers spaced cleanly along the track
  const sleeperGeo = new BoxGeometry(1.18, 0.07, 0.22);
  const upVec = new Vector3(0, 1, 0);
  const sleeperCount = 34;
  for (let i = 0; i <= sleeperCount; i++) {
    const t = i / sleeperCount;
    const p = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const right = new Vector3().crossVectors(tangent, upVec).normalize();
    const sleeper = new Mesh(sleeperGeo, sleeperMat);
    sleeper.position.set(p.x, 0.14, p.z);
    sleeper.lookAt(p.x + right.x, 0.14, p.z + right.z);
    sleeper.rotateY(Math.PI / 2);
    sleeper.receiveShadow = true;
    sleeper.castShadow = true;
    scene.add(sleeper);
  }

  // Low-poly pine trees & trackside lanterns for LearnOps railway craft
  const trunkMat = new MeshStandardMaterial({ color: "#6f4e37", roughness: 0.9 });
  const leafDarkMat = new MeshStandardMaterial({ color: "#3f7a58", roughness: 0.85 });
  const leafLightMat = new MeshStandardMaterial({ color: "#559164", roughness: 0.82 });
  const poleMat = new MeshStandardMaterial({ color: "#34424d", metalness: 0.45, roughness: 0.55 });

  const treeSpots: ReadonlyArray<readonly [number, number, number]> = [
    [-10.2, -3.5, 1.1],
    [-8.6, -4.3, 0.88],
    [-5.3, -4.5, 0.95],
    [0.0, -4.7, 1.18],
    [1.3, -4.2, 0.85],
    [5.6, -4.4, 0.95],
    [8.8, -4.1, 0.92],
    [10.3, -3.2, 1.08],
  ];
  for (const [x, z, scale] of treeSpots) {
    const tree = new Group();
    tree.position.set(x, 0.05, z);
    tree.scale.setScalar(scale);
    const trunk = new Mesh(new CylinderGeometry(0.11, 0.15, 0.58, 7), trunkMat);
    trunk.position.y = 0.29;
    trunk.castShadow = true;
    tree.add(trunk);
    const lower = new Mesh(new ConeGeometry(0.62, 1.15, 7), leafDarkMat);
    lower.position.y = 0.95;
    lower.castShadow = true;
    tree.add(lower);
    const upper = new Mesh(new ConeGeometry(0.46, 0.92, 7), leafLightMat);
    upper.position.y = 1.48;
    upper.castShadow = true;
    tree.add(upper);
    scene.add(tree);
  }

  for (const t of [0.22, 0.5, 0.78]) {
    const p = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const right = new Vector3().crossVectors(tangent, upVec).normalize();
    const postPos = p.clone().addScaledVector(right, 1.35);
    const pole = new Mesh(new CylinderGeometry(0.045, 0.06, 1.45, 8), poleMat);
    pole.position.set(postPos.x, 0.76, postPos.z);
    pole.castShadow = true;
    scene.add(pole);
    const bulb = new Mesh(new SphereGeometry(0.13, 12, 12), lanternMat);
    bulb.position.set(postPos.x, 1.56, postPos.z);
    scene.add(bulb);
  }

  // Station-specific interactive VFX references
  const bffBarrierPivot = new Group();
  const apiShieldGroup = new Group();
  const apiShieldMat = new MeshBasicMaterial({
    color: TONE_HEX.amber,
    transparent: true,
    opacity: 0.18,
    side: DoubleSide,
    depthWrite: false,
  });
  const apiShieldRingMat = new MeshBasicMaterial({
    color: TONE_HEX.amber,
    transparent: true,
    opacity: 0.45,
    side: DoubleSide,
  });
  const dbHaloGroup = new Group();
  const dbHaloMats: MeshBasicMaterial[] = [];

  const screenTexture = createScreenTexture();
  const barrierTexture = createStripedBarrierTexture();

  const hitboxes: Mesh[] = [];
  const stationVisuals = new Map<StationId, StationVisual>();

  const buildStationVisual = (id: StationId, trackT: number): StationVisual => {
    const curvePos = trackCurve.getPointAt(trackT);
    const tangent = trackCurve.getTangentAt(trackT).normalize();
    const right = new Vector3().crossVectors(tangent, upVec).normalize();
    // Place architecture slightly behind the track for unobstructed view of the packet train
    const stationPos = curvePos.clone().addScaledVector(right, -2.05);

    const group = new Group();
    group.position.set(stationPos.x, 0.06, stationPos.z);

    const liftGroup = new Group();
    group.add(liftGroup);

    const stoneMat = new MeshStandardMaterial({ color: "#d5cbb8", roughness: 0.85 });
    const plinth = new Mesh(new CylinderGeometry(1.58, 1.72, 0.24, 24), stoneMat);
    plinth.position.y = 0.12;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    liftGroup.add(plinth);

    const baseRingMat = new MeshBasicMaterial({
      color: "#d99b00",
      transparent: true,
      opacity: id === selectedStation ? 0.92 : 0.16,
      side: DoubleSide,
    });
    const baseRing = new Mesh(new RingGeometry(1.72, 1.98, 36), baseRingMat);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.04;
    group.add(baseRing);

    const accentMat = new MeshStandardMaterial({
      color: id === "browser" ? "#3b4244" : id === "bff" ? "#0f766e" : id === "api" ? "#c99200" : "#0b6b54",
      emissive: new Color("#000000"),
      emissiveIntensity: 0.08,
      roughness: 0.42,
      metalness: 0.18,
    });

    const creamWallMat = new MeshStandardMaterial({ color: "#f3ece0", roughness: 0.78 });
    const darkMetalMat = new MeshStandardMaterial({ color: "#2d3748", metalness: 0.55, roughness: 0.4 });

    if (id === "browser") {
      // Terminal kiosk arch + angled crisp screen facade
      const body = new Mesh(new BoxGeometry(1.9, 1.55, 0.42), darkMetalMat);
      body.position.set(0, 1.15, 0);
      body.rotation.x = -0.08;
      body.castShadow = true;
      liftGroup.add(body);

      const screen = new Mesh(
        new PlaneGeometry(1.66, 1.06),
        new MeshBasicMaterial({ map: screenTexture }),
      );
      screen.position.set(0, 1.18, 0.22);
      screen.rotation.x = -0.08;
      liftGroup.add(screen);

      const stand = new Mesh(new BoxGeometry(0.45, 0.55, 0.35), accentMat);
      stand.position.set(0, 0.45, -0.04);
      stand.castShadow = true;
      liftGroup.add(stand);

      const canopy = new Mesh(new BoxGeometry(2.25, 0.14, 0.88), accentMat);
      canopy.position.set(0, 2.02, 0.16);
      canopy.castShadow = true;
      liftGroup.add(canopy);
    } else if (id === "bff") {
      // Railway gatehouse booth + animated striped barrier arm across the track!
      const house = new Mesh(new BoxGeometry(1.65, 1.65, 1.35), creamWallMat);
      house.position.set(0, 1.05, 0);
      house.castShadow = true;
      house.receiveShadow = true;
      liftGroup.add(house);

      const roof = new Mesh(new BoxGeometry(2.02, 0.28, 1.72), accentMat);
      roof.position.set(0, 2.0, 0);
      roof.castShadow = true;
      liftGroup.add(roof);

      const win = new Mesh(new BoxGeometry(1.05, 0.65, 0.08), windowGlowMat);
      win.position.set(0, 1.28, 0.68);
      liftGroup.add(win);

      const dome = new Mesh(new SphereGeometry(0.22, 16, 12), accentMat);
      dome.position.set(0, 2.26, 0);
      liftGroup.add(dome);

      // Barrier post on the station rim reaching over the track
      const postLocal = new Vector3(0.72, 1.16, 1.12);
      const barrierPost = new Mesh(new BoxGeometry(0.22, 1.08, 0.22), darkMetalMat);
      barrierPost.position.set(postLocal.x, 0.72, postLocal.z);
      barrierPost.castShadow = true;
      liftGroup.add(barrierPost);

      // YXZ order: rotate Z to raise/lower arm, then Y=-PI/2 aims local +X directly along +Z across the rails.
      bffBarrierPivot.rotation.order = "YXZ";
      bffBarrierPivot.position.copy(postLocal);
      bffBarrierPivot.rotation.set(0, -Math.PI / 2, 1.12);
      const arm = new Mesh(
        new BoxGeometry(2.35, 0.14, 0.12),
        new MeshStandardMaterial({ map: barrierTexture, roughness: 0.45 }),
      );
      arm.position.set(1.12, 0, 0);
      arm.castShadow = true;
      const counterweight = new Mesh(new BoxGeometry(0.32, 0.28, 0.24), accentMat);
      counterweight.position.set(-0.34, 0, 0);
      bffBarrierPivot.add(arm, counterweight);
      liftGroup.add(bffBarrierPivot);
    } else if (id === "api") {
      // Fortified station tower with translucent shield ring facing approaching train
      const lower = new Mesh(new BoxGeometry(1.72, 1.25, 1.55), creamWallMat);
      lower.position.set(0, 0.85, 0);
      lower.castShadow = true;
      liftGroup.add(lower);

      const upper = new Mesh(new BoxGeometry(1.24, 1.05, 1.12), accentMat);
      upper.position.set(0, 1.98, 0);
      upper.castShadow = true;
      liftGroup.add(upper);

      const spire = new Mesh(new CylinderGeometry(0.05, 0.08, 0.78, 8), darkMetalMat);
      spire.position.set(0, 2.86, 0);
      liftGroup.add(spire);

      const beacon = new Mesh(new SphereGeometry(0.14, 12, 12), windowGlowMat);
      beacon.position.set(0, 3.28, 0);
      liftGroup.add(beacon);

      for (const side of [-0.94, 0.94]) {
        const rib = new Mesh(new BoxGeometry(0.22, 1.5, 0.36), darkMetalMat);
        rib.position.set(side, 0.98, 0.3);
        rib.castShadow = true;
        liftGroup.add(rib);
      }

      const apiWin = new Mesh(new BoxGeometry(0.75, 0.38, 0.08), windowGlowMat);
      apiWin.position.set(0, 1.95, 0.58);
      liftGroup.add(apiWin);

      // Shield mounted in front of the tower angled 3/4 toward the camera and incoming rails
      apiShieldGroup.position.set(-0.52, 1.32, 1.65);
      apiShieldGroup.rotation.y = 0.58;
      const shieldDisc = new Mesh(new RingGeometry(0.08, 1.05, 32), apiShieldMat);
      const shieldInnerRim = new Mesh(new TorusGeometry(0.62, 0.04, 8, 28), apiShieldRingMat);
      const shieldRim = new Mesh(new TorusGeometry(1.05, 0.085, 12, 40), apiShieldRingMat);
      apiShieldGroup.add(shieldDisc, shieldInnerRim, shieldRim);
      apiShieldGroup.scale.setScalar(0.68);
      liftGroup.add(apiShieldGroup);
    } else {
      // Cylindrical PostgreSQL data silo vault with 3 rotating version halo rings
      const silo = new Mesh(new CylinderGeometry(0.95, 1.02, 2.05, 28), darkMetalMat);
      silo.position.set(0, 1.24, 0);
      silo.castShadow = true;
      liftGroup.add(silo);

      for (const y of [0.65, 1.25, 1.82]) {
        const band = new Mesh(new TorusGeometry(1.01, 0.06, 10, 32), accentMat);
        band.rotation.x = Math.PI / 2;
        band.position.y = y;
        liftGroup.add(band);
      }

      const dome = new Mesh(new SphereGeometry(0.94, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), accentMat);
      dome.position.y = 2.26;
      dome.castShadow = true;
      liftGroup.add(dome);

      dbHaloGroup.position.set(0, 1.45, 0);
      const tilts: ReadonlyArray<readonly [number, number, number]> = [
        [0.42, 0.1, 1.38],
        [-0.38, 0.65, 1.56],
        [0.12, -0.52, 1.72],
      ];
      for (const [rx, rz, radius] of tilts) {
        const haloMat = new MeshBasicMaterial({
          color: TONE_HEX.good,
          transparent: true,
          opacity: 0.42,
        });
        dbHaloMats.push(haloMat);
        const halo = new Mesh(new TorusGeometry(radius, 0.045, 8, 42), haloMat);
        halo.rotation.set(Math.PI / 2 + rx, 0, rz);
        dbHaloGroup.add(halo);
      }
      liftGroup.add(dbHaloGroup);
    }

    // Floating crisp name badge sprite (fog & toneMapping off so text stays sharp in day & night)
    const labelTex = new CanvasTexture(drawLabelCanvas(currentLabels[id], DAY_THEME, id === selectedStation));
    const labelMat = new SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthTest: false,
      fog: false,
      toneMapped: false,
    });
    const labelSprite = new Sprite(labelMat);
    labelSprite.position.set(0, labelHeight(id), 0);
    labelSprite.scale.set(LABEL_SIZE.width, LABEL_SIZE.height, 1);
    labelSprite.renderOrder = 10;
    group.add(labelSprite);

    // Generous invisible hitbox for effortless clicking on desktop & 360px mobile
    const hitbox = new Mesh(
      new CylinderGeometry(1.9, 1.9, 3.6, 12),
      new MeshBasicMaterial({ visible: false }),
    );
    hitbox.position.set(0, 1.65, 0);
    hitbox.userData.stationId = id;
    group.add(hitbox);
    hitboxes.push(hitbox);

    scene.add(group);
    return {
      id,
      root: group,
      liftGroup,
      hitbox,
      baseRingMat,
      accentMat,
      labelSprite,
      labelMat,
      position: stationPos,
      hoverAmount: 0,
      shakeStart: -1,
    };
  };

  for (const st of STATIONS) {
    stationVisuals.set(st.id, buildStationVisual(st.id, st.trackT));
  }

  // Animated 3D Packet Train on the curve
  const trainGroup = new Group();
  const chassisMat = new MeshStandardMaterial({ color: "#1e293b", roughness: 0.45, metalness: 0.35 });
  const bodyMat = new MeshStandardMaterial({ color: "#f8fafc", roughness: 0.38, metalness: 0.12 });
  const beaconMat = new MeshStandardMaterial({
    color: TONE_HEX.request,
    emissive: new Color(TONE_HEX.request),
    emissiveIntensity: 0.85,
    roughness: 0.18,
  });

  const chassis = new Mesh(new BoxGeometry(0.92, 0.24, 1.72), chassisMat);
  chassis.position.y = 0.22;
  chassis.castShadow = true;
  trainGroup.add(chassis);

  const cabin = new Mesh(new BoxGeometry(0.84, 0.56, 1.48), bodyMat);
  cabin.position.y = 0.58;
  cabin.castShadow = true;
  trainGroup.add(cabin);

  const stripe = new Mesh(new BoxGeometry(0.88, 0.16, 1.52), beaconMat);
  stripe.position.y = 0.48;
  trainGroup.add(stripe);

  const domePod = new Mesh(new SphereGeometry(0.32, 18, 14), beaconMat);
  domePod.position.set(0, 0.94, 0.05);
  trainGroup.add(domePod);

  const noseLamp = new Mesh(new SphereGeometry(0.11, 10, 10), beaconMat);
  noseLamp.position.set(0, 0.52, 0.78);
  trainGroup.add(noseLamp);

  const glowHaloMat = new MeshBasicMaterial({
    color: TONE_HEX.request,
    transparent: true,
    opacity: 0.28,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const trainHalo = new Mesh(new SphereGeometry(0.75, 16, 12), glowHaloMat);
  trainHalo.position.y = 0.72;
  trainGroup.add(trainHalo);

  scene.add(trainGroup);

  // Expanding shockwave ring at impact / celebration
  const shockwaveMat = new MeshBasicMaterial({
    color: TONE_HEX.good,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
  });
  const shockwave = new Mesh(new RingGeometry(0.35, 0.55, 36), shockwaveMat);
  shockwave.rotation.x = -Math.PI / 2;
  shockwave.visible = false;
  scene.add(shockwave);

  let shockwaveActive = false;
  let shockwaveStart = 0;

  // Pooled burst particles
  const particleGeo = new OctahedronGeometry(0.14, 0);
  const particles: BurstParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const mat = new MeshBasicMaterial({ color: TONE_HEX.good, transparent: true, opacity: 0 });
    const mesh = new Mesh(particleGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    particles.push({ mesh, mat, vel: new Vector3(), active: false, age: 0 });
  }

  function triggerShockwave(origin: Vector3, colorHex: string, now: number) {
    shockwave.position.set(origin.x, 0.42, origin.z);
    shockwaveMat.color.set(colorHex);
    shockwaveMat.opacity = 0.9;
    shockwave.scale.setScalar(0.5);
    shockwave.visible = true;
    shockwaveActive = true;
    shockwaveStart = now;
  }

  function triggerBurst(origin: Vector3, colorHex: string, count = PARTICLE_COUNT) {
    if (isStill()) return;
    let spawned = 0;
    for (const p of particles) {
      if (spawned >= count) break;
      const angle = (spawned / count) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 2.0 + Math.random() * 2.8;
      p.mesh.position.set(origin.x, 1.05, origin.z);
      p.vel.set(Math.cos(angle) * speed, 3.2 + Math.random() * 2.6, Math.sin(angle) * speed);
      p.mat.color.set(colorHex);
      p.mat.opacity = 1;
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      p.active = true;
      p.age = 0;
      spawned++;
    }
  }

  function placeTrain(t: number, bob = 0, facingForward = true) {
    const clamped = Math.max(0.02, Math.min(0.98, t));
    const p = trackCurve.getPointAt(clamped);
    const tangent = trackCurve.getTangentAt(clamped).normalize();
    trainGroup.position.set(p.x, p.y + 0.08 + bob, p.z);
    const dir = facingForward ? tangent : tangent.clone().negate();
    trainGroup.lookAt(trainGroup.position.x + dir.x, trainGroup.position.y, trainGroup.position.z + dir.z);
  }

  function setPacketColor(hex: string) {
    beaconMat.color.set(hex);
    beaconMat.emissive.set(hex);
    glowHaloMat.color.set(hex);
  }

  function refreshStationLabel(visual: StationVisual) {
    const palette = currentNight ? NIGHT_THEME : DAY_THEME;
    const oldMap = visual.labelMat.map;
    visual.labelMat.map = new CanvasTexture(
      drawLabelCanvas(currentLabels[visual.id], palette, visual.id === selectedStation || visual.id === hoveredStation),
    );
    visual.labelMat.needsUpdate = true;
    oldMap?.dispose();
  }

  function applyTheme(night: boolean) {
    currentNight = night;
    const palette = night ? NIGHT_THEME : DAY_THEME;
    scene.background = new Color(palette.sky);
    fog.color.set(palette.fog);
    sun.color.set(palette.sunColor);
    sun.intensity = palette.sun;
    hemi.color.set(palette.hemiSky);
    hemi.groundColor.set(palette.hemiGround);
    hemi.intensity = palette.hemiIntensity;
    meadowMat.color.set(palette.meadow);
    earthMat.color.set(palette.earth);
    ballastMat.color.set(palette.ballast);
    sleeperMat.color.set(palette.sleeper);
    railMat.color.set(palette.rail);
    windowGlowMat.emissiveIntensity = night ? 1.35 : 0.3;
    lanternMat.emissiveIntensity = night ? 1.55 : 0.35;
    for (const visual of stationVisuals.values()) refreshStationLabel(visual);
  }

  // Camera orbit state (gentle clamped parallax)
  let baseDistance = 19.5;
  let baseHeight = 7.4;
  let targetYaw = 0;
  let targetPitch = 0;
  let yaw = 0;
  let pitch = 0;

  function updateCamera() {
    const r = baseDistance;
    const cosP = Math.cos(pitch);
    camera.position.set(
      Math.sin(yaw) * r * cosP,
      baseHeight + Math.sin(pitch) * 6.5,
      Math.cos(yaw) * r * cosP,
    );
    camera.lookAt(0, 1.05, -0.55);
  }

  // Flight animation state
  type FlightState = "idle" | "outbound" | "impact" | "return" | "done";
  let flightState: FlightState = "idle";
  let flightStart = 0;
  let trainT = STATIONS[0]!.trackT;
  let lastReportedStation: StationId = "browser";

  // Target states for bespoke station props
  let barrierTarget = 1.12; // open upward
  let barrierCurrent = 1.12;
  let shieldTargetScale = 0.72;
  let shieldTargetOpacity = 0.16;
  let haloSpeed = 0.55;
  let haloColor = TONE_HEX.good;

  function applyStationOutcome(scenarioId: ScenarioId, active: boolean) {
    if (!active) {
      barrierTarget = 1.12;
      shieldTargetScale = 0.72;
      shieldTargetOpacity = 0.14;
      haloSpeed = 0.55;
      haloColor = TONE_HEX.good;
      return;
    }
    if (scenarioId === "expired-401") {
      barrierTarget = 0.0; // Slam horizontal across the track!
      shieldTargetScale = 0.72;
      shieldTargetOpacity = 0.14;
      haloSpeed = 0.55;
      haloColor = TONE_HEX.good;
    } else if (scenarioId === "invalid-400") {
      barrierTarget = 1.12;
      shieldTargetScale = 1.32; // Expand amber shield!
      shieldTargetOpacity = 0.52;
      haloSpeed = 0.55;
      haloColor = TONE_HEX.good;
    } else if (scenarioId === "conflict-409") {
      barrierTarget = 1.12;
      shieldTargetScale = 0.72;
      shieldTargetOpacity = 0.14;
      haloSpeed = 3.6; // Spin halos fast & pulse violet!
      haloColor = TONE_HEX.accent;
    } else {
      barrierTarget = 1.12;
      shieldTargetScale = 0.72;
      shieldTargetOpacity = 0.14;
      haloSpeed = 1.85;
      haloColor = TONE_HEX.good;
    }
  }

  function startFlight(scenarioId: ScenarioId) {
    currentScenarioId = scenarioId;
    const scenario = getScenario(scenarioId);
    const stopIdx = STATIONS.findIndex((s) => s.id === scenario.stopStation);
    const stopStation = STATIONS[stopIdx] ?? STATIONS[3]!;
    const responseColor = TONE_HEX[scenario.tone];

    if (isStill()) {
      flightState = "done";
      trainT = STATIONS[0]!.trackT;
      placeTrain(trainT, 0, true);
      setPacketColor(responseColor);
      applyStationOutcome(scenarioId, true);
      barrierCurrent = barrierTarget;
      bffBarrierPivot.rotation.z = barrierCurrent;
      apiShieldGroup.scale.setScalar(shieldTargetScale);
      apiShieldMat.opacity = shieldTargetOpacity;
      apiShieldRingMat.opacity = shieldTargetOpacity + 0.25;
      for (const mat of dbHaloMats) mat.color.set(haloColor);
      onPhaseChange?.("done", stopStation.id);
      requestFrame();
      return;
    }

    applyStationOutcome(scenarioId, false);
    setPacketColor(TONE_HEX.request);
    flightState = "outbound";
    flightStart = performance.now();
    lastReportedStation = "browser";
    onPhaseChange?.("sending", "browser");
    requestFrame();
  }

  function resetFlight() {
    flightState = "idle";
    trainT = STATIONS[0]!.trackT;
    placeTrain(trainT, 0, true);
    setPacketColor(TONE_HEX.request);
    applyStationOutcome(currentScenarioId, false);
    shockwave.visible = false;
    shockwaveActive = false;
    for (const p of particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    onPhaseChange?.("idle", "browser");
    requestFrame();
  }

  // Pointer & raycast strictly using canvas.getBoundingClientRect()
  const raycaster = new Raycaster();
  const pointerNdc = new Vector2();
  let dragging = false;
  let pointerMoved = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;

  function pickStation(clientX: number, clientY: number): StationId | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(hitboxes, false);
    const hit = hits[0];
    return (hit?.object.userData.stationId as StationId | undefined) ?? null;
  }

  function updateHover(next: StationId | null) {
    if (hoveredStation === next) return;
    const prev = hoveredStation;
    hoveredStation = next;
    canvas.dataset.over = String(next !== null);
    if (prev) {
      const v = stationVisuals.get(prev);
      if (v) refreshStationLabel(v);
    }
    if (next) {
      const v = stationVisuals.get(next);
      if (v) refreshStationLabel(v);
    }
    requestFrame();
  }

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      dragging = true;
      pointerMoved = 0;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      canvas.dataset.dragging = "true";
    },
    { signal: abort.signal },
  );

  window.addEventListener(
    "pointermove",
    (event) => {
      if (dragging) {
        const dx = event.clientX - lastPointerX;
        const dy = event.clientY - lastPointerY;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        pointerMoved += Math.hypot(dx, dy);
        targetYaw = Math.max(-0.42, Math.min(0.42, targetYaw - dx * 0.0045));
        targetPitch = Math.max(-0.14, Math.min(0.24, targetPitch + dy * 0.0032));
        requestFrame();
        return;
      }
      if (event.target === canvas) {
        updateHover(pickStation(event.clientX, event.clientY));
      }
    },
    { signal: abort.signal },
  );

  window.addEventListener(
    "pointerup",
    (event) => {
      if (!dragging) return;
      dragging = false;
      canvas.dataset.dragging = "false";
      if (pointerMoved < DRAG_CLICK_LIMIT_PX && event.target === canvas) {
        const hit = pickStation(event.clientX, event.clientY);
        if (hit) onStationClick(hit);
      }
    },
    { signal: abort.signal },
  );

  const cancelDrag = () => {
    if (!dragging) return;
    dragging = false;
    canvas.dataset.dragging = "false";
  };
  canvas.addEventListener("pointercancel", cancelDrag, { signal: abort.signal });
  window.addEventListener("blur", cancelDrag, { signal: abort.signal });

  canvas.addEventListener(
    "pointerleave",
    () => {
      updateHover(null);
    },
    { signal: abort.signal },
  );

  canvas.addEventListener(
    "dblclick",
    () => {
      targetYaw = 0;
      targetPitch = 0;
      requestFrame();
    },
    { signal: abort.signal },
  );

  // Resize handling
  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    const aspect = width / height;
    camera.aspect = aspect;
    // Compute distance from horizontal FOV so the entire 4-station island stays framed on 360px portrait too.
    const vFovRad = (camera.fov * Math.PI) / 180;
    const hFovHalfTan = Math.tan(vFovRad / 2) * aspect;
    baseDistance = Math.max(15, (aspect < 2 ? 13.2 : 10.6) / Math.max(0.28, hFovHalfTan));
    baseHeight = aspect < 1.05 ? 11.2 : 6;
    camera.updateProjectionMatrix();
    // Màn hẹp thì nhãn thu theo cảnh tới mức không đọc nổi: phóng chữ lên đủ 12px, xếp so le cho khỏi đè nhau.
    const pxPerUnit = height / (2 * Math.tan(vFovRad / 2) * Math.hypot(baseDistance, baseHeight));
    const grow = Math.max(1, SMALLEST_LABEL_PX / (LABEL_TEXT_HEIGHT * pxPerUnit));
    [...stationVisuals.values()].forEach(({ id, labelSprite }, index) => {
      labelSprite.scale.set(LABEL_SIZE.width * grow, LABEL_SIZE.height * grow, 1);
      const isTight = grow > 1.5;
      const raised = isTight && index % 2 === 1 ? LABEL_SIZE.height * grow : 0;
      labelSprite.position.y = (isTight ? labelHeight("api") : labelHeight(id)) + (LABEL_SIZE.height * (grow - 1)) / 2 + raised;
    });
    updateCamera();
    requestFrame();
  }

  let disposed = false;
  let isSeen = true;
  let rafId = 0;
  let lastNow = performance.now();

  function requestFrame() {
    if (disposed || document.hidden || rafId) return;
    rafId = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    rafId = 0;
    if (disposed || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    const still = isStill();

    // Smooth camera parallax damping
    if (still) {
      yaw = targetYaw;
      pitch = targetPitch;
    } else {
      yaw += (targetYaw - yaw) * Math.min(1, dt * 8);
      pitch += (targetPitch - pitch) * Math.min(1, dt * 8);
    }
    updateCamera();

    // Flight animation timeline
    const scenario = getScenario(currentScenarioId);
    const stopMeta = STATIONS.find((s) => s.id === scenario.stopStation) ?? STATIONS[3]!;
    const startT = STATIONS[0]!.trackT;
    const endT = stopMeta.trackT;
    const legSpan = Math.max(0.28, endT - startT);
    const outboundMs = 820 + legSpan * 1050;
    const impactMs = 420;
    const returnMs = 700 + legSpan * 820;

    if (still && flightState !== "idle" && flightState !== "done") {
      flightState = "done";
      trainT = startT;
      placeTrain(trainT, 0, true);
      applyStationOutcome(currentScenarioId, true);
      setPacketColor(TONE_HEX[scenario.tone]);
      shockwaveActive = false;
      shockwave.visible = false;
      for (const p of particles) {
        p.active = false;
        p.mesh.visible = false;
      }
      for (const mat of dbHaloMats) mat.color.set(haloColor);
      onPhaseChange?.("done", stopMeta.id);
    } else if (flightState === "outbound") {
      const elapsed = now - flightStart;
      const p = Math.min(1, elapsed / outboundMs);
      const eased = easeInOutCubic(p);
      trainT = startT + (endT - startT) * eased;
      placeTrain(trainT, Math.sin(now * 0.018) * 0.045, true);

      // Emit station pass updates as the train crosses them
      for (let i = STATIONS.length - 1; i >= 0; i--) {
        const st = STATIONS[i]!;
        if (trainT >= st.trackT - 0.05 && st.id !== lastReportedStation) {
          lastReportedStation = st.id;
          onPhaseChange?.("sending", st.id);
          break;
        }
      }

      if (p >= 1) {
        flightState = "impact";
        flightStart = now;
        applyStationOutcome(currentScenarioId, true);
        setPacketColor(TONE_HEX[scenario.tone]);
        const impactPos = trackCurve.getPointAt(endT);
        triggerShockwave(impactPos, TONE_HEX[scenario.tone], now);
        triggerBurst(impactPos, TONE_HEX[scenario.tone], 22);
      }
    } else if (flightState === "impact") {
      const elapsed = now - flightStart;
      const p = Math.min(1, elapsed / impactMs);
      const recoil = Math.sin(p * Math.PI) * 0.045;
      trainT = Math.max(startT, endT - recoil);
      placeTrain(trainT, Math.sin(p * Math.PI) * 0.14, true);
      if (p >= 1) {
        flightState = "return";
        flightStart = now;
        onPhaseChange?.("returning", stopMeta.id);
      }
    } else if (flightState === "return") {
      const elapsed = now - flightStart;
      const p = Math.min(1, elapsed / returnMs);
      const eased = easeInOutCubic(p);
      trainT = endT - (endT - startT) * eased;
      placeTrain(trainT, Math.sin(now * 0.015) * 0.035, false);
      if (p >= 1) {
        flightState = "done";
        trainT = startT;
        placeTrain(trainT, 0, true);
        onPhaseChange?.("done", stopMeta.id);
      }
    } else {
      const idleBob = still ? 0 : Math.sin(now * 0.003) * 0.04;
      placeTrain(startT, idleBob, true);
    }

    // Animate station props
    if (still) {
      barrierCurrent = barrierTarget;
      bffBarrierPivot.rotation.z = barrierCurrent;
      apiShieldGroup.scale.setScalar(shieldTargetScale);
      apiShieldMat.opacity = shieldTargetOpacity;
      apiShieldRingMat.opacity = shieldTargetOpacity + 0.22;
    } else {
      barrierCurrent += (barrierTarget - barrierCurrent) * Math.min(1, dt * 11);
      bffBarrierPivot.rotation.z = barrierCurrent;

      const curShieldScale = apiShieldGroup.scale.x;
      const nextShieldScale = curShieldScale + (shieldTargetScale - curShieldScale) * Math.min(1, dt * 8);
      apiShieldGroup.scale.setScalar(nextShieldScale);
      apiShieldMat.opacity += (shieldTargetOpacity - apiShieldMat.opacity) * Math.min(1, dt * 8);
      apiShieldRingMat.opacity = Math.min(0.95, apiShieldMat.opacity + 0.28);

      dbHaloGroup.rotation.y += dt * haloSpeed;
      for (let i = 0; i < dbHaloMats.length; i++) {
        const mat = dbHaloMats[i]!;
        mat.color.set(haloColor);
        mat.opacity = 0.34 + 0.2 * Math.sin(now * 0.004 + i * 1.4);
      }
    }

    // Station hover lift, selection ring & wrong-guess shake
    for (const visual of stationVisuals.values()) {
      const isSelected = visual.id === selectedStation;
      const isHovered = visual.id === hoveredStation;
      const goalHover = isHovered ? 1 : isSelected ? 0.45 : 0;
      visual.hoverAmount = still
        ? goalHover
        : visual.hoverAmount + (goalHover - visual.hoverAmount) * Math.min(1, dt * 10);
      visual.liftGroup.position.y = visual.hoverAmount * 0.14;
      visual.baseRingMat.opacity = isSelected ? 0.92 : isHovered ? 0.62 : 0.14;
      visual.baseRingMat.color.set(isSelected ? "#f5b700" : isHovered ? "#0f9f79" : "#94a3b8");
      visual.accentMat.emissive.set(isSelected || isHovered ? "#9e7200" : "#000000");
      visual.accentMat.emissiveIntensity = isSelected ? 0.24 : isHovered ? 0.18 : 0.06;

      if (visual.shakeStart >= 0) {
        const age = (now - visual.shakeStart) / 1000;
        if (age >= SHAKE_DURATION || still) {
          visual.liftGroup.position.x = 0;
          visual.shakeStart = -1;
        } else {
          const decay = 1 - age / SHAKE_DURATION;
          visual.liftGroup.position.x = Math.sin(age * 48) * 0.24 * decay;
        }
      }
    }

    // Expanding shockwave ring
    if (shockwaveActive) {
      const age = (now - shockwaveStart) / 1000;
      if (age >= SHOCKWAVE_DURATION || still) {
        shockwaveActive = false;
        shockwave.visible = false;
      } else {
        const p = age / SHOCKWAVE_DURATION;
        shockwave.scale.setScalar(0.5 + p * 4.4);
        shockwaveMat.opacity = (1 - p) * 0.85;
      }
    }

    // Pooled burst particles
    let activeParticles = 0;
    for (const p of particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= PARTICLE_DURATION) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      activeParticles++;
      p.vel.y -= 8.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 4.5;
      p.mesh.rotation.y += dt * 3.8;
      const life = 1 - p.age / PARTICLE_DURATION;
      p.mesh.scale.setScalar(Math.max(0.05, life));
      p.mat.opacity = life;
    }

    renderer.render(scene, camera);
    canvas.dataset.drawn = "true";

    // Cuộn khỏi cảnh thì ngừng phần trang trí; gói tin đang chạy vẫn đi hết để kết quả bên dưới không treo.
    const busy =
      (!still && isSeen) ||
      flightState === "outbound" ||
      flightState === "impact" ||
      flightState === "return" ||
      shockwaveActive ||
      activeParticles > 0;
    if (busy && !still) {
      requestFrame();
    }
  }

  const syncAppearance = () => {
    const nextNight = isNight();
    if (nextNight !== currentNight) {
      applyTheme(nextNight);
    }
    requestFrame();
  };

  const handleVisibility = () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      return;
    }
    // Tránh khung hình đầu sau khi mở lại tab bị nhảy bước thời gian.
    lastNow = performance.now();
    requestFrame();
  };

  const watching = new MutationObserver(syncAppearance);
  watching.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  systemDark.addEventListener("change", syncAppearance, { signal: abort.signal });
  reducedMotion.addEventListener("change", requestFrame, { signal: abort.signal });
  document.addEventListener("visibilitychange", handleVisibility, { signal: abort.signal });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    onUnavailable();
  }, { signal: abort.signal });

  const seeing = new IntersectionObserver(([entry]) => {
    isSeen = entry?.isIntersecting ?? true;
    if (isSeen) {
      lastNow = performance.now();
      requestFrame();
    }
  });
  seeing.observe(canvas);
  const resizing = new ResizeObserver(resize);
  resizing.observe(canvas);

  applyTheme(isNight());
  placeTrain(STATIONS[0]!.trackT, 0, true);
  resize();

  return {
    setSelectedStation(stationId) {
      const prev = selectedStation;
      selectedStation = stationId;
      const prevV = stationVisuals.get(prev);
      const nextV = stationVisuals.get(stationId);
      if (prevV) refreshStationLabel(prevV);
      if (nextV) refreshStationLabel(nextV);
      requestFrame();
    },
    setHoveredStation(stationId) {
      updateHover(stationId);
    },
    setScenario(scenarioId, autoPlay = false) {
      currentScenarioId = scenarioId;
      if (autoPlay) {
        startFlight(scenarioId);
      } else {
        applyStationOutcome(scenarioId, flightState === "done");
        requestFrame();
      }
    },
    fire(scenarioId) {
      startFlight(scenarioId);
    },
    reset() {
      resetFlight();
    },
    resetCamera() {
      targetYaw = 0;
      targetPitch = 0;
      requestFrame();
    },
    updateLabels(nextLabels) {
      currentLabels = { ...nextLabels };
      for (const visual of stationVisuals.values()) refreshStationLabel(visual);
      requestFrame();
    },
    celebrateStation(stationId) {
      const v = stationVisuals.get(stationId);
      if (!v) return;
      const now = performance.now();
      triggerShockwave(v.position, TONE_HEX.good, now);
      triggerBurst(v.position, TONE_HEX.good, 20);
      requestFrame();
    },
    shakeStation(stationId) {
      const v = stationVisuals.get(stationId);
      if (!v) return;
      v.shakeStart = performance.now();
      triggerShockwave(v.position, TONE_HEX.bad, v.shakeStart);
      requestFrame();
    },
    stop() {
      disposed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      abort.abort();
      watching.disconnect();
      resizing.disconnect();
      seeing.disconnect();
      land.dispose();
      disposeObjectTree(scene);
      sun.shadow.map?.dispose();
      renderer.dispose();
      // Trả ngữ cảnh đồ họa ngay để không tích tụ context khi rời trang nhiều lần.
      renderer.forceContextLoss();
    },
  };
}

function noopHandle(): HttpMicroscopeSceneHandle {
  return {
    setSelectedStation: () => {},
    setHoveredStation: () => {},
    setScenario: () => {},
    fire: () => {},
    reset: () => {},
    resetCamera: () => {},
    updateLabels: () => {},
    celebrateStation: () => {},
    shakeStation: () => {},
    stop: () => {},
  };
}
