import { createFramePace } from "@/features/shell/frame-pace";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  Euler,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from "three";
import type { ControlState, PropId, SimPhase, SimulationMetrics, SwitchMode } from "./load-balancer-data";

export interface SceneSnapshot {
  phase: SimPhase;
  controls: ControlState;
  metrics: SimulationMetrics;
  waveIndex: number;
}

export interface LoadBalancerSceneOptions {
  canvas: HTMLCanvasElement;
  initial: SceneSnapshot;
  onToggleProp: (propId: PropId) => void;
  onHoverProp: (propId: PropId | null) => void;
  onUnavailable: () => void;
}

export interface LoadBalancerSceneHandle {
  update: (snapshot: SceneSnapshot) => void;
  pulseProp: (propId: PropId) => void;
  stop: () => void;
}

type PacketKind = "read" | "write" | "flood";
type PacketRoute = "a" | "b" | "cache" | "block";

interface Packet {
  active: boolean;
  kind: PacketKind;
  route: PacketRoute;
  t: number;
  speed: number;
  laneOffset: number;
  bobPhase: number;
  sparked: boolean;
  recoil: boolean;
  recoilAge: number;
  recoilOrigin: Vector3;
  recoilVel: Vector3;
}

interface Puff {
  active: boolean;
  mesh: Mesh;
  age: number;
  life: number;
  vel: Vector3;
}

interface Spark {
  active: boolean;
  mesh: Mesh;
  material: MeshBasicMaterial;
  age: number;
  life: number;
}

interface ServerRig {
  group: Group;
  barMesh: Mesh;
  barMaterial: MeshStandardMaterial;
  beaconMaterial: MeshStandardMaterial;
  smokeOrigin: Vector3;
  displayLoad: number;
  overloaded: boolean;
  baseZ: number;
  smokeTimer: number;
}

const DAY_THEME = {
  sky: "#d9e6de",
  fog: "#d9e6de",
  sun: 2.8,
  sunColor: "#fff0d6",
  ambientSky: "#f4faf6",
  ambientGround: "#8f9e8c",
  ambient: 1.55,
  ground: "#b8c9bc",
  plinth: "#d8dfd9",
  ballast: "#8e968f",
  sleeper: "#6b5a4b",
  rail: "#4a5661",
  lampGlow: 0.15,
};

const NIGHT_THEME = {
  sky: "#17191a",
  fog: "#1d2021",
  sun: 1.05,
  sunColor: "#ffe9b8",
  ambientSky: "#6f7a75",
  ambientGround: "#232627",
  ambient: 0.96,
  ground: "#262b2c",
  plinth: "#363c3e",
  ballast: "#2a2e30",
  sleeper: "#3f322a",
  rail: "#a7b1ac",
  lampGlow: 3.1,
};

const COLOR_EMERALD = new Color("#10b981");
const COLOR_AMBER = new Color("#f59e0b");
const COLOR_CORAL = new Color("#ef4444");
const COLOR_BLUE = new Color("#3b82f6");
const COLOR_CYAN = new Color("#06b6d4");
const COLOR_GOLD = new Color("#eab308");
const COLOR_SLATE = new Color("#64748b");
const COLOR_OFF_GHOST = new Color("#475569");

const PACKET_POOL_READ = 26;
const PACKET_POOL_WRITE = 22;
const PACKET_POOL_FLOOD = 22;
const PUFF_POOL = 18;
const SPARK_POOL = 14;

function makeBadgeTexture(label: string, accent: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#16202c";
    ctx.beginPath();
    ctx.roundRect(8, 8, 112, 112, 22);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 68px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 64, 68);
  }
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeStripeTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, 128, 32);
    ctx.fillStyle = "#dc2626";
    for (let x = -32; x < 160; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 32);
      ctx.lineTo(x + 16, 32);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 16, 0);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function startLoadBalancerScene(
  options: LoadBalancerSceneOptions,
): LoadBalancerSceneHandle | null {
  const { canvas, onToggleProp, onHoverProp, onUnavailable } = options;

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
    return null;
  }

  if (!renderer.getContext()) {
    renderer.dispose();
    onUnavailable();
    return null;
  }

  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const bgColor = new Color(DAY_THEME.sky);
  const sceneFog = new Fog(DAY_THEME.fog, 28, 72);
  scene.background = bgColor;
  scene.fog = sceneFog;
  const camera = new PerspectiveCamera(34, 16 / 9, 0.5, 140);
  camera.position.set(0.2, 14.5, 22.8);
  camera.lookAt(0, 0.8, -0.3);

  const textures: Texture[] = [];
  const geometries: { dispose(): void }[] = [];
  const materials: Material[] = [];

  const trackGeo = <T extends { dispose(): void }>(geo: T): T => {
    geometries.push(geo);
    return geo;
  };
  const trackMat = <T extends Material>(mat: T): T => {
    materials.push(mat);
    return mat;
  };
  const trackTex = <T extends Texture>(tex: T): T => {
    textures.push(tex);
    return tex;
  };

  // Lighting
  const ambient = new HemisphereLight(DAY_THEME.ambientSky, DAY_THEME.ambientGround, DAY_THEME.ambient);
  const sun = new DirectionalLight(DAY_THEME.sunColor, DAY_THEME.sun);
  sun.position.set(-12, 22, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.08;
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 55;
  scene.add(ambient, sun);

  // Shared themed materials
  const groundMat = trackMat(new MeshStandardMaterial({ color: DAY_THEME.ground, roughness: 0.92 }));
  const plinthMat = trackMat(new MeshStandardMaterial({ color: DAY_THEME.plinth, roughness: 0.82 }));
  const ballastMat = trackMat(new MeshStandardMaterial({ color: DAY_THEME.ballast, roughness: 0.95 }));
  const sleeperMat = trackMat(new MeshStandardMaterial({ color: DAY_THEME.sleeper, roughness: 0.9 }));
  const railMat = trackMat(new MeshStandardMaterial({ color: DAY_THEME.rail, metalness: 0.65, roughness: 0.35 }));
  const lampGlowMat = trackMat(
    new MeshStandardMaterial({ color: "#fff3d6", emissive: "#ffd180", emissiveIntensity: 0.15 }),
  );
  const bodySteelMat = trackMat(new MeshStandardMaterial({ color: "#334155", metalness: 0.4, roughness: 0.45 }));
  const lightTrimMat = trackMat(new MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.55 }));

  // Ground apron & yard platform
  const ground = new Mesh(trackGeo(new PlaneGeometry(90, 70)), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.35;
  ground.receiveShadow = true;
  scene.add(ground);

  const deck = new Mesh(trackGeo(new BoxGeometry(26.5, 0.36, 12.2)), plinthMat);
  deck.position.set(-0.2, -0.18, 0);
  deck.receiveShadow = true;
  scene.add(deck);

  // Track curves (Entry -> Switch -> Branch A / B -> DB Vault -> Exit)
  const curveA = new CatmullRomCurve3([
    new Vector3(-12.2, 0.38, 0),
    new Vector3(-8.4, 0.38, 0),
    new Vector3(-4.2, 0.38, 0),
    new Vector3(-1.3, 0.38, -2.55),
    new Vector3(2.2, 0.38, -3.4),
    new Vector3(5.0, 0.38, -2.0),
    new Vector3(7.0, 0.38, -0.3),
    new Vector3(11.6, 0.38, 0),
  ]);
  const curveB = new CatmullRomCurve3([
    new Vector3(-12.2, 0.38, 0),
    new Vector3(-8.4, 0.38, 0),
    new Vector3(-4.2, 0.38, 0),
    new Vector3(-1.3, 0.38, 2.55),
    new Vector3(2.2, 0.38, 3.4),
    new Vector3(5.0, 0.38, 2.0),
    new Vector3(7.0, 0.38, 0.3),
    new Vector3(11.6, 0.38, 0),
  ]);
  const curveCache = new CatmullRomCurve3([
    new Vector3(-12.2, 0.38, 0),
    new Vector3(-8.4, 0.38, 0),
    new Vector3(-4.2, 0.38, 0),
    new Vector3(-0.6, 0.55, 0),
    new Vector3(4.2, 0.55, 0),
    new Vector3(11.6, 0.38, 0),
  ]);

  // Draw rails & sleepers cleanly along curves
  const sleeperGeo = trackGeo(new BoxGeometry(0.18, 0.08, 1.18));
  const ballastGeo = trackGeo(new BoxGeometry(0.55, 0.07, 1.48));
  const railSegGeo = trackGeo(new BoxGeometry(0.56, 0.08, 0.08));

  const placeRailSamples = (curve: CatmullRomCurve3, startT: number, endT: number, steps: number) => {
    const pos = new Vector3();
    const tan = new Vector3();
    const right = new Vector3();
    for (let i = 0; i <= steps; i++) {
      const t = startT + ((endT - startT) * i) / steps;
      curve.getPoint(t, pos);
      curve.getTangent(t, tan);
      const yaw = Math.atan2(-tan.z, tan.x);
      right.set(-tan.z, 0, tan.x).normalize();

      const ballast = new Mesh(ballastGeo, ballastMat);
      ballast.position.set(pos.x, 0.03, pos.z);
      ballast.rotation.y = yaw;
      ballast.receiveShadow = true;
      scene.add(ballast);

      const sleeper = new Mesh(sleeperGeo, sleeperMat);
      sleeper.position.set(pos.x, 0.08, pos.z);
      sleeper.rotation.y = yaw;
      sleeper.receiveShadow = true;
      scene.add(sleeper);

      for (const side of [-0.36, 0.36]) {
        const rail = new Mesh(railSegGeo, railMat);
        rail.position.set(pos.x + right.x * side, 0.14, pos.z + right.z * side);
        rail.rotation.y = yaw;
        scene.add(rail);
      }
    }
  };
  placeRailSamples(curveA, 0, 1, 38);
  placeRailSamples(curveB, 0.3, 0.85, 22);

  // Branch indicator LED strips (show active switch branch visually)
  const indAMat = trackMat(new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 1.4 }));
  const indBMat = trackMat(new MeshStandardMaterial({ color: COLOR_SLATE, emissive: COLOR_EMERALD, emissiveIntensity: 0 }));
  const indA = new Mesh(trackGeo(new BoxGeometry(2.6, 0.06, 0.12)), indAMat);
  indA.position.set(-2.2, 0.13, -1.65);
  indA.rotation.y = 0.72;
  const indB = new Mesh(trackGeo(new BoxGeometry(2.6, 0.06, 0.12)), indBMat);
  indB.position.set(-2.2, 0.13, 1.65);
  indB.rotation.y = -0.72;
  scene.add(indA, indB);

  // Entry & exit portals
  const addPortal = (x: number, accentHex: string) => {
    const portal = new Group();
    portal.position.set(x, 0, 0);
    const pillarGeo = trackGeo(new BoxGeometry(0.9, 2.2, 0.45));
    const left = new Mesh(pillarGeo, bodySteelMat);
    left.position.set(0, 1.1, -1.0);
    left.castShadow = true;
    const right = new Mesh(pillarGeo, bodySteelMat);
    right.position.set(0, 1.1, 1.0);
    right.castShadow = true;
    const lintel = new Mesh(trackGeo(new BoxGeometry(1.0, 0.42, 2.55)), lightTrimMat);
    lintel.position.set(0, 2.25, 0);
    lintel.castShadow = true;
    const stripe = new Mesh(
      trackGeo(new BoxGeometry(1.06, 0.14, 2.1)),
      trackMat(new MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.7 })),
    );
    stripe.position.set(0, 2.04, 0);
    portal.add(left, right, lintel, stripe);
    scene.add(portal);
  };
  addPortal(-11.8, "#0ea5e9");
  addPortal(11.4, "#10b981");

  // Decorative yard lamp posts
  const lampPostGeo = trackGeo(new CylinderGeometry(0.06, 0.09, 2.6, 8));
  const lampCapGeo = trackGeo(new SphereGeometry(0.18, 10, 8));
  for (const [lx, lz] of [
    [-10.1, -4.8],
    [4.4, -4.9],
    [10.0, 4.7],
    [-6.2, 4.8],
  ] as const) {
    const post = new Mesh(lampPostGeo, bodySteelMat);
    post.position.set(lx, 1.3, lz);
    post.castShadow = true;
    const bulb = new Mesh(lampCapGeo, lampGlowMat);
    bulb.position.set(lx, 2.65, lz);
    scene.add(post, bulb);
  }

  // Interactive prop registry & hitboxes for raycasting
  const hitboxes: Mesh[] = [];
  const propGroups = new Map<PropId, Group>();
  const propHighlightMats = new Map<PropId, MeshStandardMaterial[]>();
  const propPulse = new Map<PropId, number>([
    ["switch", 0],
    ["cache", 0],
    ["index", 0],
    ["ratelimit", 0],
  ]);
  const registerHitbox = (group: Group, propId: PropId, size: [number, number, number], offsetY = 1.2) => {
    const box = new Mesh(
      trackGeo(new BoxGeometry(size[0], size[1], size[2])),
      trackMat(new MeshBasicMaterial({ visible: false })),
    );
    box.position.y = offsetY;
    box.userData.propId = propId;
    group.add(box);
    hitboxes.push(box);
  };

  // --- PROP 1: Rate-Limit Crossing Gate (x = -8.2, z = 0) ---
  const gateGroup = new Group();
  gateGroup.position.set(-8.2, 0, 0);
  const gateBase = new Mesh(trackGeo(new BoxGeometry(0.9, 0.45, 0.9)), plinthMat);
  gateBase.position.set(0, 0.22, 1.35);
  gateBase.castShadow = true;
  const gateMast = new Mesh(trackGeo(new CylinderGeometry(0.11, 0.14, 2.4, 10)), bodySteelMat);
  gateMast.position.set(0, 1.25, 1.35);
  gateMast.castShadow = true;
  const gateBeaconMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_CORAL, emissive: COLOR_CORAL, emissiveIntensity: 0.4 }),
  );
  const gateBeaconL = new Mesh(trackGeo(new SphereGeometry(0.16, 10, 8)), gateBeaconMat);
  gateBeaconL.position.set(0, 2.15, 1.12);
  const gateBeaconR = new Mesh(trackGeo(new SphereGeometry(0.16, 10, 8)), gateBeaconMat);
  gateBeaconR.position.set(0, 2.15, 1.58);
  const gateArmPivot = new Group();
  gateArmPivot.position.set(0, 1.35, 1.28);
  const stripeTex = trackTex(makeStripeTexture());
  const gateArmMat = trackMat(new MeshStandardMaterial({ map: stripeTex, roughness: 0.45 }));
  const gateArm = new Mesh(trackGeo(new BoxGeometry(0.16, 0.2, 2.9)), gateArmMat);
  gateArm.position.set(0, 0, -1.35);
  gateArm.castShadow = true;
  const gateCounter = new Mesh(trackGeo(new BoxGeometry(0.28, 0.34, 0.55)), bodySteelMat);
  gateCounter.position.set(0, 0, 0.28);
  gateArmPivot.add(gateArm, gateCounter);
  gateArmPivot.rotation.x = 1.22; // raised when OFF
  const gateStopPad = new Mesh(trackGeo(new CylinderGeometry(0.14, 0.18, 0.9, 8)), bodySteelMat);
  gateStopPad.position.set(0, 0.45, -1.32);
  gateGroup.add(gateBase, gateMast, gateBeaconL, gateBeaconR, gateArmPivot, gateStopPad);
  registerHitbox(gateGroup, "ratelimit", [2.6, 3.4, 3.8], 1.5);
  scene.add(gateGroup);
  propGroups.set("ratelimit", gateGroup);
  propHighlightMats.set("ratelimit", [gateBeaconMat, gateArmMat]);

  // --- PROP 2: Mechanical Track Switch Lever (x = -4.2, z = 0) ---
  const switchGroup = new Group();
  switchGroup.position.set(-4.2, 0, 0);
  const switchPlinth = new Mesh(trackGeo(new BoxGeometry(1.45, 0.42, 1.1)), bodySteelMat);
  switchPlinth.position.set(0, 0.21, 1.48);
  switchPlinth.castShadow = true;
  const leverPivot = new Group();
  leverPivot.position.set(0, 0.45, 1.48);
  const leverShaft = new Mesh(trackGeo(new CylinderGeometry(0.08, 0.1, 2.25, 10)), lightTrimMat);
  leverShaft.position.y = 1.12;
  leverShaft.castShadow = true;
  const leverKnobMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_AMBER, emissive: COLOR_AMBER, emissiveIntensity: 0.9, roughness: 0.3 }),
  );
  const leverKnob = new Mesh(trackGeo(new SphereGeometry(0.29, 14, 10)), leverKnobMat);
  leverKnob.position.y = 2.3;
  leverPivot.add(leverShaft, leverKnob);
  // Mechanical frog blade on the main rail
  const frogPivot = new Group();
  frogPivot.position.set(-0.6, 0.22, 0);
  const frogMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 0.7, metalness: 0.5, roughness: 0.35 }),
  );
  const frogBlade = new Mesh(trackGeo(new BoxGeometry(1.9, 0.14, 0.24)), frogMat);
  frogBlade.position.set(0.95, 0, 0);
  frogBlade.castShadow = true;
  frogPivot.add(frogBlade);
  // Signal dome beside switch
  const switchLampMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 0.8 }),
  );
  const switchHousing = new Mesh(trackGeo(new BoxGeometry(0.55, 0.55, 0.55)), bodySteelMat);
  switchHousing.position.set(0, 0.65, 2.15);
  const switchLamp = new Mesh(trackGeo(new SphereGeometry(0.2, 10, 8)), switchLampMat);
  switchLamp.position.set(0, 1.05, 2.15);
  switchGroup.add(switchPlinth, leverPivot, frogPivot, switchHousing, switchLamp);
  registerHitbox(switchGroup, "switch", [3.0, 3.6, 4.2], 1.5);
  scene.add(switchGroup);
  propGroups.set("switch", switchGroup);
  propHighlightMats.set("switch", [leverKnobMat, frogMat, switchLampMat]);

  // --- PROP 3: Redis Cache Pad (x = -0.5, z = 0) ---
  const cacheGroup = new Group();
  cacheGroup.position.set(-0.5, 0, 0);
  const cacheBaseMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_OFF_GHOST, emissive: COLOR_CYAN, emissiveIntensity: 0, roughness: 0.45 }),
  );
  const cacheBase = new Mesh(trackGeo(new CylinderGeometry(1.65, 1.85, 0.34, 8)), cacheBaseMat);
  cacheBase.position.y = 0.17;
  cacheBase.castShadow = true;
  cacheBase.receiveShadow = true;
  const cacheRingMat = trackMat(
    new MeshStandardMaterial({
      color: COLOR_CYAN,
      emissive: COLOR_CYAN,
      emissiveIntensity: 0.15,
      transparent: true,
      opacity: 0.45,
      roughness: 0.2,
    }),
  );
  const cacheHalo = new Mesh(trackGeo(new TorusGeometry(1.42, 0.08, 12, 32)), cacheRingMat);
  cacheHalo.rotation.x = Math.PI / 2;
  cacheHalo.position.y = 0.9;
  const cacheCrystals: Mesh[] = [];
  const crystalGeo = trackGeo(new OctahedronGeometry(0.36, 0));
  const crystalMat = trackMat(
    new MeshStandardMaterial({
      color: COLOR_EMERALD,
      emissive: COLOR_CYAN,
      emissiveIntensity: 0.1,
      transparent: true,
      opacity: 0.35,
      roughness: 0.2,
      metalness: 0.2,
    }),
  );
  const crystalOffsets: [number, number, number][] = [
    [0, 1.15, 0],
    [-0.78, 0.78, -0.52],
    [0.78, 0.78, -0.52],
    [-0.78, 0.78, 0.52],
    [0.78, 0.78, 0.52],
  ];
  for (const [cx, cy, cz] of crystalOffsets) {
    const crystal = new Mesh(crystalGeo, crystalMat);
    crystal.position.set(cx, cy, cz);
    crystal.scale.set(0.8, 1.45, 0.8);
    crystal.castShadow = true;
    cacheGroup.add(crystal);
    cacheCrystals.push(crystal);
  }
  cacheGroup.add(cacheBase, cacheHalo);
  registerHitbox(cacheGroup, "cache", [3.6, 3.0, 3.6], 1.2);
  scene.add(cacheGroup);
  propGroups.set("cache", cacheGroup);
  propHighlightMats.set("cache", [cacheBaseMat, crystalMat, cacheRingMat]);

  // --- Servers A & B (x = +2.2, z = -3.4 / +3.4) ---
  const createServer = (label: string, z: number, badgeColor: string): ServerRig => {
    const group = new Group();
    group.position.set(2.2, 0, z);
    const tower = new Mesh(trackGeo(new BoxGeometry(2.15, 2.7, 1.8)), bodySteelMat);
    tower.position.y = 1.35;
    tower.castShadow = true;
    tower.receiveShadow = true;
    const cap = new Mesh(trackGeo(new BoxGeometry(2.35, 0.22, 2.0)), lightTrimMat);
    cap.position.y = 2.78;
    cap.castShadow = true;
    // Rack louvers
    for (let i = 0; i < 3; i++) {
      const slit = new Mesh(trackGeo(new BoxGeometry(1.55, 0.14, 1.86)), plinthMat);
      slit.position.set(0, 0.75 + i * 0.58, 0);
      group.add(slit);
    }
    // Badge plate facing the camera
    const badgeTex = trackTex(makeBadgeTexture(label, badgeColor));
    const badge = new Mesh(
      trackGeo(new BoxGeometry(0.95, 0.95, 0.08)),
      trackMat(new MeshBasicMaterial({ map: badgeTex })),
    );
    badge.position.set(-0.35, 2.0, 0.94);
    // Vertical 3D LED load meter bar on the right front face
    const meterBack = new Mesh(trackGeo(new BoxGeometry(0.36, 2.08, 0.12)), plinthMat);
    meterBack.position.set(0.62, 1.36, 0.9);
    const barMaterial = trackMat(
      new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 1.0 }),
    );
    const barMesh = new Mesh(trackGeo(new BoxGeometry(0.26, 1.9, 0.16)), barMaterial);
    barMesh.position.set(0.62, 0.42, 0.94);
    // Chimney vent for overload smoke
    const chimney = new Mesh(trackGeo(new CylinderGeometry(0.22, 0.26, 0.42, 10)), bodySteelMat);
    chimney.position.set(-0.62, 3.05, 0);
    const beaconMaterial = trackMat(
      new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 0.7 }),
    );
    const beacon = new Mesh(trackGeo(new SphereGeometry(0.22, 10, 8)), beaconMaterial);
    beacon.position.set(0.62, 3.08, 0);
    group.add(tower, cap, badge, meterBack, barMesh, chimney, beacon);
    scene.add(group);
    return {
      group,
      barMesh,
      barMaterial,
      beaconMaterial,
      smokeOrigin: new Vector3(2.2 - 0.62, 3.35, z),
      displayLoad: 0,
      overloaded: false,
      baseZ: z,
      smokeTimer: 0,
    };
  };
  const serverA = createServer("A", -3.4, "#38bdf8");
  const serverB = createServer("B", 3.4, "#a78bfa");

  // --- PROP 4: PostgreSQL Vault & DB Index Ring (x = +7.0, z = 0) ---
  const dbGroup = new Group();
  dbGroup.position.set(7.0, 0, 0);
  const dbPlinth = new Mesh(trackGeo(new CylinderGeometry(2.05, 2.25, 0.36, 18)), plinthMat);
  dbPlinth.position.y = 0.18;
  dbPlinth.receiveShadow = true;
  const dbBodyMat = trackMat(new MeshStandardMaterial({ color: "#1e3a5f", metalness: 0.35, roughness: 0.48 }));
  const dbBody = new Mesh(trackGeo(new CylinderGeometry(1.42, 1.48, 2.5, 20)), dbBodyMat);
  dbBody.position.y = 1.6;
  dbBody.castShadow = true;
  const dbCoreMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_BLUE, emissive: COLOR_BLUE, emissiveIntensity: 0.65 }),
  );
  const dbBand1 = new Mesh(trackGeo(new TorusGeometry(1.46, 0.08, 10, 28)), dbCoreMat);
  dbBand1.rotation.x = Math.PI / 2;
  dbBand1.position.y = 1.2;
  const dbBand2 = new Mesh(trackGeo(new TorusGeometry(1.46, 0.08, 10, 28)), dbCoreMat);
  dbBand2.rotation.x = Math.PI / 2;
  dbBand2.position.y = 2.05;
  const dbCap = new Mesh(trackGeo(new CylinderGeometry(1.08, 1.44, 0.48, 20)), lightTrimMat);
  dbCap.position.y = 3.08;
  dbCap.castShadow = true;
  const dbBadgeTex = trackTex(makeBadgeTexture("DB", "#eab308"));
  const dbBadge = new Mesh(
    trackGeo(new BoxGeometry(1.0, 1.0, 0.08)),
    trackMat(new MeshBasicMaterial({ map: dbBadgeTex })),
  );
  dbBadge.position.set(0, 1.62, 1.48);
  // Spinning Gold/Emerald DB Index Ring
  const indexRingPivot = new Group();
  indexRingPivot.position.set(0, 1.6, 0);
  const indexRingMat = trackMat(
    new MeshStandardMaterial({
      color: COLOR_SLATE,
      emissive: COLOR_GOLD,
      emissiveIntensity: 0.08,
      metalness: 0.72,
      roughness: 0.28,
    }),
  );
  const indexRing = new Mesh(trackGeo(new TorusGeometry(2.15, 0.14, 12, 36)), indexRingMat);
  indexRing.rotation.x = Math.PI / 2;
  indexRingPivot.add(indexRing);
  const nodeGeo = trackGeo(new BoxGeometry(0.32, 0.32, 0.32));
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const node = new Mesh(nodeGeo, indexRingMat);
    node.position.set(Math.cos(angle) * 2.15, 0, Math.sin(angle) * 2.15);
    indexRingPivot.add(node);
  }
  dbGroup.add(dbPlinth, dbBody, dbBand1, dbBand2, dbCap, dbBadge, indexRingPivot);
  registerHitbox(dbGroup, "index", [4.8, 3.8, 4.8], 1.7);
  scene.add(dbGroup);
  propGroups.set("index", dbGroup);
  propHighlightMats.set("index", [indexRingMat, dbCoreMat]);

  // Diegetic floating keycap badges (1=switch, 2=cache, 3=index, 4=ratelimit)
  const addKeycap = (parent: Group, key: string, accent: string, y: number, z = 0) => {
    const tex = trackTex(makeBadgeTexture(key, accent));
    const mat = trackMat(new SpriteMaterial({ map: tex, fog: false, toneMapped: false, depthTest: false }));
    const sprite = new Sprite(mat);
    sprite.position.set(0, y, z);
    sprite.scale.set(1.05, 1.05, 1);
    sprite.renderOrder = 20;
    parent.add(sprite);
  };
  addKeycap(switchGroup, "1", "#f5b700", 3.65, 1.48);
  addKeycap(cacheGroup, "2", "#06b6d4", 3.05);
  addKeycap(dbGroup, "3", "#eab308", 4.35);
  addKeycap(gateGroup, "4", "#ef4444", 3.3, 1.35);

  // --- InstancedMesh Request Packet Pools ---
  const readGeo = trackGeo(new OctahedronGeometry(0.26, 0));
  const readMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_EMERALD, emissive: COLOR_EMERALD, emissiveIntensity: 0.45, roughness: 0.25 }),
  );
  const readMesh = new InstancedMesh(readGeo, readMat, PACKET_POOL_READ);
  readMesh.instanceMatrix.setUsage(DynamicDrawUsage);

  const writeGeo = trackGeo(new BoxGeometry(0.38, 0.3, 0.38));
  const writeMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_BLUE, emissive: COLOR_BLUE, emissiveIntensity: 0.4, roughness: 0.3 }),
  );
  const writeMesh = new InstancedMesh(writeGeo, writeMat, PACKET_POOL_WRITE);
  writeMesh.instanceMatrix.setUsage(DynamicDrawUsage);

  const floodGeo = trackGeo(new OctahedronGeometry(0.32, 0));
  const floodMat = trackMat(
    new MeshStandardMaterial({ color: COLOR_CORAL, emissive: COLOR_CORAL, emissiveIntensity: 0.75, roughness: 0.25 }),
  );
  const floodMesh = new InstancedMesh(floodGeo, floodMat, PACKET_POOL_FLOOD);
  floodMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  scene.add(readMesh, writeMesh, floodMesh);

  const makePacketPool = (size: number, kind: PacketKind): Packet[] =>
    Array.from({ length: size }, () => ({
      active: false,
      kind,
      route: "a",
      t: 0,
      speed: 0.3,
      laneOffset: 0,
      bobPhase: 0,
      sparked: false,
      recoil: false,
      recoilAge: 0,
      recoilOrigin: new Vector3(),
      recoilVel: new Vector3(),
    }));
  const readPackets = makePacketPool(PACKET_POOL_READ, "read");
  const writePackets = makePacketPool(PACKET_POOL_WRITE, "write");
  const floodPackets = makePacketPool(PACKET_POOL_FLOOD, "flood");

  // Pooled smoke spheres
  const puffGeo = trackGeo(new SphereGeometry(0.32, 8, 6));
  const puffMat = trackMat(new MeshBasicMaterial({ color: "#cbd5e1", transparent: true, opacity: 0.65 }));
  const puffs: Puff[] = Array.from({ length: PUFF_POOL }, () => {
    const mesh = new Mesh(puffGeo, puffMat);
    mesh.visible = false;
    scene.add(mesh);
    return { active: false, mesh, age: 0, life: 1.4, vel: new Vector3() };
  });

  // Pooled burst ring sparks (cache hit / 429 block / 503 drop)
  const sparkGeo = trackGeo(new RingGeometry(0.28, 0.44, 18));
  const sparks: Spark[] = Array.from({ length: SPARK_POOL }, () => {
    const material = trackMat(new MeshBasicMaterial({ color: COLOR_EMERALD, transparent: true, opacity: 0, side: 2 }));
    const mesh = new Mesh(sparkGeo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    return { active: false, mesh, material, age: 0, life: 0.55 };
  });

  const spawnPuff = (origin: Vector3) => {
    const slot = puffs.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = 1.15 + Math.random() * 0.45;
    slot.mesh.position.copy(origin);
    slot.mesh.scale.setScalar(0.5);
    slot.mesh.visible = true;
    slot.vel.set((Math.random() - 0.5) * 0.4, 1.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4);
  };

  const spawnSpark = (pos: Vector3, color: Color) => {
    const slot = sparks.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = 0.5;
    slot.mesh.position.set(pos.x, pos.y + 0.3, pos.z);
    slot.mesh.scale.setScalar(0.5);
    slot.material.color.copy(color);
    slot.material.opacity = 0.9;
    slot.mesh.visible = true;
  };

  // Scratch math objects (zero allocations inside frame loop)
  const tmpPos = new Vector3();
  const tmpTan = new Vector3();
  const tmpMat = new Matrix4();
  const tmpQuat = new Quaternion();
  const tmpEuler = new Euler();
  const tmpScale = new Vector3();
  const zeroMatrix = new Matrix4().makeScale(0, 0, 0);
  const raycaster = new Raycaster();
  const ndc = new Vector2();

  // Live scene state
  let snapshot: SceneSnapshot = options.initial;
  let hoveredProp: PropId | null = null;
  let rrToggle = false;
  let spawnReadAcc = 0;
  let spawnWriteAcc = 0;
  let spawnFloodAcc = 0;
  let leverAngle = -0.45;
  let frogAngle = -0.35;
  let gateAngle = 1.22;
  let cacheGlow = 0;
  let indexGlow = 0;
  let lastTime = performance.now();
  let animTime = 0;
  let rafId = 0;
  let restTimer = 0;
  /** Lúc xin khung kế tiếp trong vòng vẽ liên tục. Bằng 0 là khung lẻ, không dùng để đo máy. */
  let askedAt = 0;
  const pace = createFramePace();
  let stopped = false;

  const abort = new AbortController();
  const root = document.documentElement;
  const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const isStill = () => reducedQuery.matches || root.dataset.motion === "off";
  const isNight = () =>
    root.dataset.theme === "dark" || (root.dataset.theme !== "light" && darkQuery.matches);

  const applyTheme = () => {
    const mood = isNight() ? NIGHT_THEME : DAY_THEME;
    bgColor.set(mood.sky);
    sceneFog.color.set(mood.fog);
    ambient.color.set(mood.ambientSky);
    ambient.groundColor.set(mood.ambientGround);
    ambient.intensity = mood.ambient;
    sun.color.set(mood.sunColor);
    sun.intensity = mood.sun;
    groundMat.color.set(mood.ground);
    plinthMat.color.set(mood.plinth);
    ballastMat.color.set(mood.ballast);
    sleeperMat.color.set(mood.sleeper);
    railMat.color.set(mood.rail);
    lampGlowMat.emissiveIntensity = mood.lampGlow;
  };

  const pickProp = (clientX: number, clientY: number): PropId | null => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(hitboxes, false);
    const hit = hits[0]?.object.userData.propId as PropId | undefined;
    return hit ?? null;
  };

  const requestDraw = () => {
    if (stopped || document.hidden || rafId !== 0 || restTimer !== 0) return;
    lastTime = performance.now();
    askedAt = 0;
    rafId = requestAnimationFrame(renderFrame);
  };

  const askNextFrame = () => {
    restTimer = 0;
    askedAt = performance.now();
    rafId = requestAnimationFrame(renderFrame);
  };

  const cancelDraw = () => {
    cancelAnimationFrame(rafId);
    clearTimeout(restTimer);
    rafId = 0;
    restTimer = 0;
  };

  const setHovered = (prop: PropId | null) => {
    if (prop === hoveredProp) return;
    hoveredProp = prop;
    canvas.dataset.hovered = prop ?? "";
    onHoverProp(prop);
    requestDraw();
  };

  canvas.addEventListener(
    "pointermove",
    (event) => setHovered(pickProp(event.clientX, event.clientY)),
    { signal: abort.signal },
  );
  canvas.addEventListener("pointerleave", () => setHovered(null), { signal: abort.signal });
  canvas.addEventListener(
    "click",
    (event) => {
      const prop = pickProp(event.clientX, event.clientY);
      if (prop) {
        propPulse.set(prop, 1);
        onToggleProp(prop);
        requestDraw();
      }
    },
    { signal: abort.signal },
  );
  canvas.addEventListener(
    "webglcontextlost",
    (event) => {
      event.preventDefault();
      if (!stopped) onUnavailable();
    },
    { signal: abort.signal },
  );

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * pace.sharpness);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Lùi camera sớm ở khung dọc/hẹp để thấy trọn 4 thiết bị tương tác.
    const narrow = camera.aspect < 1.5;
    camera.position.set(0.2, narrow ? 15.6 : 12.2, narrow ? 25.5 : 19.0);
    camera.lookAt(0, 0.7, -0.2);
    camera.updateProjectionMatrix();
    requestDraw();
  };

  const handleAppearance = () => {
    applyTheme();
    requestDraw();
  };

  const handleVisibility = () => {
    // Dừng hẳn vòng vẽ khi tab bị ẩn để không tốn pin và CPU.
    if (document.hidden) {
      cancelDraw();
    } else {
      requestDraw();
    }
  };

  const observer = new MutationObserver(handleAppearance);
  observer.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  darkQuery.addEventListener("change", handleAppearance, { signal: abort.signal });
  reducedQuery.addEventListener("change", requestDraw, { signal: abort.signal });
  document.addEventListener("visibilitychange", handleVisibility, { signal: abort.signal });
  const resizer = new ResizeObserver(resize);
  resizer.observe(canvas);
  applyTheme();
  resize();

  const chooseBranch = (mode: SwitchMode): "a" | "b" => {
    if (mode === "server-a") return "a";
    if (mode === "server-b") return "b";
    rrToggle = !rrToggle;
    return rrToggle ? "a" : "b";
  };

  const spawnPacket = (pool: Packet[], route: PacketRoute, speed: number) => {
    const slot = pool.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.route = route;
    slot.t = 0;
    slot.speed = speed;
    slot.laneOffset = (Math.random() - 0.5) * 0.28;
    slot.bobPhase = Math.random() * Math.PI * 2;
    slot.sparked = false;
    slot.recoil = false;
    slot.recoilAge = 0;
  };

  const updateServerRig = (rig: ServerRig, targetLoad: number, overloaded: boolean, dt: number, still: boolean) => {
    rig.displayLoad += (targetLoad - rig.displayLoad) * (still ? 1 : Math.min(1, dt * 6));
    rig.overloaded = overloaded;
    const clamped = Math.min(1, Math.max(0.06, rig.displayLoad));
    rig.barMesh.scale.y = clamped;
    rig.barMesh.position.y = 0.42 + clamped * 0.95;
    const color = rig.displayLoad >= 0.9 ? COLOR_CORAL : rig.displayLoad >= 0.72 ? COLOR_AMBER : COLOR_EMERALD;
    rig.barMaterial.color.copy(color);
    rig.barMaterial.emissive.copy(color);
    rig.barMaterial.emissiveIntensity =
      overloaded && !still && snapshot.phase === "running"
        ? 1.5 + Math.sin(animTime * 12) * 0.45
        : overloaded
          ? 1.5
          : 0.9;
    rig.beaconMaterial.color.copy(color);
    rig.beaconMaterial.emissive.copy(color);
    rig.beaconMaterial.emissiveIntensity = overloaded ? 2.2 : 0.75;

    if (overloaded && snapshot.phase === "running" && !still) {
      rig.group.rotation.z = Math.sin(animTime * 22) * 0.032;
      rig.group.position.z = rig.baseZ + Math.cos(animTime * 18) * 0.04;
      rig.smokeTimer -= dt;
      if (rig.smokeTimer <= 0) {
        rig.smokeTimer = 0.24;
        spawnPuff(rig.smokeOrigin);
      }
    } else {
      rig.group.rotation.z = still ? 0 : rig.group.rotation.z * 0.85;
      rig.group.position.z = rig.baseZ;
    }
  };

  const stepPool = (pool: Packet[], mesh: InstancedMesh, dt: number, still: boolean) => {
    const running = snapshot.phase === "running";
    const speedFactor = running ? 1 : 0.25;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]!;
      if (!p.active) {
        mesh.setMatrixAt(i, zeroMatrix);
        continue;
      }
      if (p.recoil) {
        p.recoilAge += dt;
        if (p.recoilAge > 0.55) {
          p.active = false;
          mesh.setMatrixAt(i, zeroMatrix);
          continue;
        }
        tmpPos.copy(p.recoilOrigin).addScaledVector(p.recoilVel, p.recoilAge);
        tmpPos.y += Math.max(0, 1.8 * p.recoilAge - 4.2 * p.recoilAge * p.recoilAge);
        tmpScale.setScalar(Math.max(0.15, 1 - p.recoilAge * 1.4));
        tmpEuler.set(p.recoilAge * 9, p.recoilAge * 7, 0);
        tmpQuat.setFromEuler(tmpEuler);
        tmpMat.compose(tmpPos, tmpQuat, tmpScale);
        mesh.setMatrixAt(i, tmpMat);
        continue;
      }

      if (snapshot.phase !== "paused") {
        p.t += p.speed * dt * speedFactor;
      }
      // Recoil coral floods at crossing gate when rate limit is enabled
      if (p.kind === "flood" && snapshot.controls.rateLimitEnabled && p.t >= 0.16 && p.t <= 0.22) {
        p.recoil = true;
        p.recoilAge = 0;
        curveA.getPoint(0.16, p.recoilOrigin);
        p.recoilVel.set(-3.2 - Math.random() * 1.4, 0.8 + Math.random() * 0.7, (Math.random() - 0.5) * 2.2);
        spawnSpark(p.recoilOrigin, COLOR_CORAL);
        continue;
      }
      // Cache-hit flash spark right above Redis pad (once per packet)
      if (p.route === "cache" && !p.sparked && p.t >= 0.45) {
        p.sparked = true;
        spawnSpark(cacheGroup.position, COLOR_EMERALD);
      }
      // Drop overloaded 503 packets right at server entrance
      if (
        p.route !== "cache" &&
        p.t >= 0.52 &&
        p.t <= 0.55 &&
        ((p.route === "a" && snapshot.metrics.serverAOverloaded && Math.random() < 0.35) ||
          (p.route === "b" && snapshot.metrics.serverBOverloaded && Math.random() < 0.35))
      ) {
        const srv = p.route === "a" ? serverA : serverB;
        spawnSpark(srv.group.position, COLOR_CORAL);
        p.active = false;
        mesh.setMatrixAt(i, zeroMatrix);
        continue;
      }

      if (p.t >= 1) {
        p.active = false;
        mesh.setMatrixAt(i, zeroMatrix);
        continue;
      }

      const curve = p.route === "cache" ? curveCache : p.route === "a" ? curveA : curveB;
      curve.getPoint(p.t, tmpPos);
      curve.getTangent(p.t, tmpTan);
      tmpPos.z += p.laneOffset;
      tmpPos.y += still ? 0.18 : 0.22 + Math.sin(animTime * 8 + p.bobPhase) * 0.06;
      const yaw = Math.atan2(-tmpTan.z, tmpTan.x);
      tmpEuler.set(0, yaw, p.kind === "flood" && !still ? animTime * 5 : 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.setScalar(1);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      mesh.setMatrixAt(i, tmpMat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const renderStaticPackets = () => {
    const { switchMode, cacheEnabled, rateLimitEnabled } = snapshot.controls;
    const placeSample = (mesh: InstancedMesh, index: number, curve: CatmullRomCurve3, t: number) => {
      curve.getPoint(t, tmpPos);
      curve.getTangent(t, tmpTan);
      tmpPos.y += 0.18;
      tmpEuler.set(0, Math.atan2(-tmpTan.z, tmpTan.x), 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.setScalar(1);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      mesh.setMatrixAt(index, tmpMat);
    };

    for (let i = 0; i < PACKET_POOL_READ; i++) readMesh.setMatrixAt(i, zeroMatrix);
    for (let i = 0; i < PACKET_POOL_WRITE; i++) writeMesh.setMatrixAt(i, zeroMatrix);
    for (let i = 0; i < PACKET_POOL_FLOOD; i++) floodMesh.setMatrixAt(i, zeroMatrix);

    const readStops = [0.22, 0.45, 0.72];
    if (cacheEnabled) {
      readStops.forEach((t, idx) => placeSample(readMesh, idx, curveCache, t));
    } else if (switchMode === "round-robin") {
      placeSample(readMesh, 0, curveA, 0.34);
      placeSample(readMesh, 1, curveB, 0.34);
      placeSample(readMesh, 2, curveA, 0.72);
    } else {
      const target = switchMode === "server-b" ? curveB : curveA;
      readStops.forEach((t, idx) => placeSample(readMesh, idx, target, t));
    }

    if (switchMode === "round-robin") {
      placeSample(writeMesh, 0, curveA, 0.56);
      placeSample(writeMesh, 1, curveB, 0.56);
    } else {
      const target = switchMode === "server-b" ? curveB : curveA;
      placeSample(writeMesh, 0, target, 0.56);
    }

    if (snapshot.waveIndex === 3) {
      const floodStop = rateLimitEnabled ? 0.13 : 0.3;
      placeSample(floodMesh, 0, curveA, floodStop);
      placeSample(floodMesh, 1, curveA, floodStop - 0.06);
    }

    readMesh.instanceMatrix.needsUpdate = true;
    writeMesh.instanceMatrix.needsUpdate = true;
    floodMesh.instanceMatrix.needsUpdate = true;

    for (const puff of puffs) {
      puff.active = false;
      puff.mesh.visible = false;
    }
    for (const spark of sparks) {
      spark.active = false;
      spark.mesh.visible = false;
    }
  };

  function renderFrame(now: number) {
    rafId = 0;
    if (stopped || document.hidden) return;
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const still = isStill();
    const activePhase = snapshot.phase === "running" || snapshot.phase === "ready";
    const animate = !still && activePhase;
    if (animate) animTime += rawDt;

    const ease = still ? 1 : Math.min(1, rawDt * 8);

    // 1. Track switch lever + frog blade + branch LEDs (reset base emissive each frame)
    const { switchMode, cacheEnabled, indexEnabled, rateLimitEnabled } = snapshot.controls;
    const targetLever = switchMode === "server-a" ? -0.45 : switchMode === "server-b" ? 0.45 : 0;
    const targetFrog = switchMode === "server-a" ? -0.42 : switchMode === "server-b" ? 0.42 : 0;
    leverAngle += (targetLever - leverAngle) * ease;
    frogAngle += (targetFrog - frogAngle) * ease;
    leverPivot.rotation.x = leverAngle;
    frogPivot.rotation.y = frogAngle;
    leverKnobMat.emissiveIntensity = 0.9;
    frogMat.emissiveIntensity = 0.7;
    switchLampMat.emissiveIntensity = 0.8;
    const aLit = switchMode === "server-a" || switchMode === "round-robin";
    const bLit = switchMode === "server-b" || switchMode === "round-robin";
    indAMat.color.copy(aLit ? COLOR_EMERALD : COLOR_SLATE);
    indAMat.emissiveIntensity = aLit ? 1.45 : 0;
    indBMat.color.copy(bLit ? COLOR_EMERALD : COLOR_SLATE);
    indBMat.emissiveIntensity = bLit ? 1.45 : 0;

    // 2. Rate-limit crossing gate arm & beacons
    const targetGate = rateLimitEnabled ? 0.02 : 1.22;
    gateAngle += (targetGate - gateAngle) * ease;
    gateArmPivot.rotation.x = gateAngle;
    gateBeaconMat.emissiveIntensity = rateLimitEnabled
      ? still || !activePhase
        ? 1.9
        : 1.3 + Math.sin(animTime * 11) * 0.9
      : 0.25;

    // 3. Redis cache pad glow & crystals
    cacheGlow += ((cacheEnabled ? 1 : 0) - cacheGlow) * ease;
    cacheBaseMat.color.lerpColors(COLOR_OFF_GHOST, COLOR_CYAN, cacheGlow);
    cacheBaseMat.emissiveIntensity = cacheGlow * 0.55;
    crystalMat.opacity = 0.28 + cacheGlow * 0.7;
    crystalMat.emissiveIntensity = 0.08 + cacheGlow * 1.1;
    cacheRingMat.opacity = 0.3 + cacheGlow * 0.7;
    cacheRingMat.emissiveIntensity = 0.1 + cacheGlow * 1.2;
    if (cacheEnabled && animate) {
      cacheHalo.rotation.z += rawDt * 1.6;
    }
    cacheCrystals.forEach((crystal, idx) => {
      const targetY = (idx === 0 ? 0.78 : 0.45) + cacheGlow * (idx === 0 ? 0.65 : 0.5);
      crystal.position.y += (targetY - crystal.position.y) * ease;
      if (cacheEnabled && animate) crystal.rotation.y += rawDt * (0.9 + idx * 0.15);
    });

    // 4. PostgreSQL vault glow & DB index ring spin
    indexGlow += ((indexEnabled ? 1 : 0) - indexGlow) * ease;
    indexRingMat.color.lerpColors(COLOR_SLATE, COLOR_GOLD, indexGlow);
    indexRingMat.emissive.lerpColors(COLOR_GOLD, COLOR_EMERALD, Math.max(0, 0.45 - snapshot.metrics.dbLoad * 0.3) * indexGlow);
    indexRingMat.emissiveIntensity = 0.08 + indexGlow * 1.15;
    indexRingPivot.rotation.z = indexGlow * 0.36;
    if (indexEnabled && animate) {
      indexRingPivot.rotation.y += rawDt * (1.2 + Math.min(2.2, snapshot.metrics.dbLoad));
    }
    const dbHot = snapshot.metrics.dbLoad > 0.85;
    dbCoreMat.color.copy(dbHot ? COLOR_CORAL : indexEnabled ? COLOR_EMERALD : COLOR_BLUE);
    dbCoreMat.emissive.copy(dbHot ? COLOR_CORAL : indexEnabled ? COLOR_EMERALD : COLOR_BLUE);
    dbCoreMat.emissiveIntensity = dbHot ? 1.5 : 0.7;

    // 5. Hover / click pulse highlights on the 4 interactive props
    let animatingPulse = false;
    for (const [propId, group] of propGroups) {
      const pulse = still ? 0 : Math.max(0, (propPulse.get(propId) ?? 0) - rawDt * 3.8);
      propPulse.set(propId, pulse);
      if (pulse > 0.01) animatingPulse = true;
      const hoverBoost = hoveredProp === propId ? 0.065 : 0;
      const targetScale = 1 + hoverBoost + pulse * 0.09;
      group.scale.setScalar(group.scale.x + (targetScale - group.scale.x) * (still ? 1 : Math.min(1, rawDt * 14)));
      if (hoveredProp === propId) {
        for (const mat of propHighlightMats.get(propId) ?? []) {
          mat.emissiveIntensity = Math.min(2.5, mat.emissiveIntensity + 0.35);
        }
      }
    }

    // 6. Servers A & B telemetry bars + overload wobble & smoke
    updateServerRig(serverA, snapshot.metrics.serverALoad, snapshot.metrics.serverAOverloaded, rawDt, still);
    updateServerRig(serverB, snapshot.metrics.serverBLoad, snapshot.metrics.serverBOverloaded, rawDt, still);

    // 7. Traffic packets: static representative layout under reduced motion, live stream otherwise.
    if (still) {
      renderStaticPackets();
    } else {
      if (snapshot.phase === "running") {
        const readRate = Math.min(9.5, 2.0 + snapshot.metrics.incomingRps * 0.025);
        const writeRate = Math.min(7.0, 1.4 + snapshot.metrics.incomingRps * 0.015);
        const floodRate = snapshot.waveIndex === 3 ? 6.2 : 0;
        spawnReadAcc += rawDt * readRate;
        spawnWriteAcc += rawDt * writeRate;
        spawnFloodAcc += rawDt * floodRate;

        while (spawnReadAcc >= 1) {
          spawnReadAcc -= 1;
          const hitCache = cacheEnabled && Math.random() < 0.62;
          spawnPacket(readPackets, hitCache ? "cache" : chooseBranch(switchMode), hitCache ? 0.42 : 0.28);
        }
        while (spawnWriteAcc >= 1) {
          spawnWriteAcc -= 1;
          const slow = snapshot.metrics.dbLoad > 0.9 && !indexEnabled;
          spawnPacket(writePackets, chooseBranch(switchMode), slow ? 0.16 : 0.26);
        }
        while (spawnFloodAcc >= 1) {
          spawnFloodAcc -= 1;
          spawnPacket(floodPackets, chooseBranch(switchMode), 0.38);
        }
      } else if (snapshot.phase === "ready") {
        // Gentle preview stream on ready state so the yard feels alive immediately.
        spawnReadAcc += rawDt * 1.4;
        if (spawnReadAcc >= 1) {
          spawnReadAcc -= 1;
          spawnPacket(readPackets, cacheEnabled ? "cache" : chooseBranch(switchMode), 0.42);
        }
      }

      stepPool(readPackets, readMesh, rawDt, still);
      stepPool(writePackets, writeMesh, rawDt, still);
      stepPool(floodPackets, floodMesh, rawDt, still);

      // 8. Update pooled smoke puffs & burst ring sparks (only advance while active)
      if (activePhase) {
        for (const puff of puffs) {
          if (!puff.active) continue;
          puff.age += rawDt;
          if (puff.age >= puff.life) {
            puff.active = false;
            puff.mesh.visible = false;
            continue;
          }
          puff.mesh.position.addScaledVector(puff.vel, rawDt);
          puff.mesh.scale.setScalar(0.45 + puff.age * 1.15);
        }
        for (const spark of sparks) {
          if (!spark.active) continue;
          spark.age += rawDt;
          if (spark.age >= spark.life) {
            spark.active = false;
            spark.mesh.visible = false;
            continue;
          }
          const prog = spark.age / spark.life;
          spark.mesh.scale.setScalar(0.5 + prog * 2.4);
          spark.material.opacity = (1 - prog) * 0.9;
        }
      }
    }

    renderer.render(scene, camera);
    canvas.dataset.drawn = "true";

    const propsSettling =
      Math.abs(targetLever - leverAngle) > 0.005 ||
      Math.abs(targetGate - gateAngle) > 0.005 ||
      Math.abs((cacheEnabled ? 1 : 0) - cacheGlow) > 0.005 ||
      Math.abs((indexEnabled ? 1 : 0) - indexGlow) > 0.005 ||
      animatingPulse;

    if (!still && !document.hidden && (activePhase || propsSettling)) {
      const frameMs = performance.now() - askedAt;
      if (askedAt !== 0 && pace.measure(frameMs)) resize();
      if (rafId !== 0) return;
      if (pace.rest === 0) askNextFrame();
      else restTimer = window.setTimeout(askNextFrame, pace.rest);
    }
  }

  requestDraw();

  return {
    update(next: SceneSnapshot) {
      snapshot = next;
      requestDraw();
    },
    pulseProp(propId: PropId) {
      propPulse.set(propId, 1);
      requestDraw();
    },
    stop() {
      stopped = true;
      cancelDraw();
      abort.abort();
      observer.disconnect();
      resizer.disconnect();
      for (const geo of geometries) geo.dispose();
      for (const tex of textures) tex.dispose();
      for (const mat of materials) mat.dispose();
      readMesh.dispose();
      writeMesh.dispose();
      floodMesh.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
