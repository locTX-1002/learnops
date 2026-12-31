import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { MeshBuilder } from "@/features/journey/journey-mesh";
import { puffTexture } from "@/features/journey/puff-texture";
import { startStage, type StageScene } from "@/features/journey/stage";
import { createContactShadowTexture } from "@/features/journey/stage-env";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DEPOT_TRACK_GAP, DEPOT_TRACK_LENGTH, type DepotSlot } from "./depot-layout";
import { createDepotTextures, disposeDepotTextures, type DepotTextureBundle } from "./depot-textures";

const DAY = {
  sky: "#e6ece8",
  sun: 3.15,
  sunColor: "#fff1d6",
  ambient: 1.85,
  plinth: "#d8dfda",
  trim: "#2c3436",
  brass: "#c7972e",
  windowOff: "#1c2428",
  lampHalo: 0.28,
  beam: 0.14,
};

const NIGHT = {
  sky: "#14191c",
  sun: 1.2,
  sunColor: "#a8c1e8",
  ambient: 0.92,
  plinth: "#363e42",
  trim: "#151a1d",
  brass: "#f5b700",
  windowOff: "#141a1d",
  lampHalo: 0.85,
  beam: 0.34,
};

interface SteamPuff {
  sprite: Sprite;
  phase: number;
  speed: number;
  driftX: number;
}

interface BayVisual {
  group: Group;
  bounds: Box3;
  headlamp: MeshStandardMaterial;
  signal: MeshStandardMaterial;
  beamMat: MeshBasicMaterial | null;
  haloRing: Mesh | null;
  puffs: SteamPuff[];
  baseGlow: number;
  baseZ: number;
  currentZ: number;
  isComplete: boolean;
  isActive: boolean;
  trackX: number;
}

class DepotScene implements StageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.5, 160);
  private readonly turntable = new Group();
  private readonly bays: BayVisual[] = [];
  private readonly lampHalos: SpriteMaterial[] = [];
  private readonly textures: DepotTextureBundle;
  private readonly puffTex = puffTexture();
  private readonly contactAoTex = createContactShadowTexture();
  private readonly sun = new DirectionalLight();
  private readonly ambient = new HemisphereLight("#ffffff", "#6f6a60");
  private readonly sharedPainted = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.44,
    metalness: 0.18,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.15,
  });
  private readonly windowOff = new MeshStandardMaterial({ color: DAY.windowOff, roughness: 0.22, metalness: 0.45 });
  private readonly windowOn = new MeshStandardMaterial({
    color: "#fff2cc",
    emissive: "#ffc93d",
    emissiveIntensity: 1.8,
    roughness: 0.18,
  });
  private readonly plinthMat: MeshStandardMaterial;
  private readonly ballastMat: MeshStandardMaterial;
  private readonly sleeperMat: MeshStandardMaterial;
  private readonly steelMat: MeshStandardMaterial;
  private readonly trimMat: MeshStandardMaterial;
  private readonly brassMat: MeshStandardMaterial;
  private readonly catenaryMat = new MeshStandardMaterial({ color: "#4d565b", roughness: 0.45, metalness: 0.72 });
  private readonly haloRingMat = new MeshStandardMaterial({
    color: "#ffd966",
    emissive: "#f5b700",
    emissiveIntensity: 0.85,
    metalness: 0.86,
    roughness: 0.22,
  });
  private selected = 0;
  private hovered = -1;
  private targetYaw = 0.24;
  private currentYaw = 0.24;
  private currentFocusX = 0;
  private last = 0;
  private nightMode = false;
  private size = { width: 1, height: 1 };
  private readonly baseWidth: number;

  constructor(private readonly slots: readonly DepotSlot[]) {
    this.baseWidth = Math.max(8, slots.length * DEPOT_TRACK_GAP + 3.4);
    this.textures = createDepotTextures(slots.length, 6);

    this.plinthMat = new MeshStandardMaterial({
      color: DAY.plinth,
      map: this.textures.concrete.map,
      bumpMap: this.textures.concrete.bumpMap,
      bumpScale: 0.04,
      roughnessMap: this.textures.concrete.roughnessMap,
      roughness: 0.9,
      metalness: 0.06,
    });
    this.ballastMat = new MeshStandardMaterial({
      map: this.textures.ballast.map,
      bumpMap: this.textures.ballast.bumpMap,
      bumpScale: 0.06,
      roughnessMap: this.textures.ballast.roughnessMap,
      roughness: 0.98,
    });
    this.sleeperMat = new MeshStandardMaterial({
      map: this.textures.oakSleeper.map,
      bumpMap: this.textures.oakSleeper.bumpMap,
      bumpScale: 0.04,
      roughness: 0.86,
    });
    this.steelMat = new MeshStandardMaterial({
      color: "#cbd4d8",
      map: this.textures.brushedSteel.map,
      roughnessMap: this.textures.brushedSteel.roughnessMap,
      roughness: 0.26,
      metalness: 0.88,
    });
    this.trimMat = new MeshStandardMaterial({
      color: DAY.trim,
      roughness: 0.48,
      metalness: 0.42,
    });
    this.brassMat = new MeshStandardMaterial({
      color: DAY.brass,
      roughness: 0.28,
      metalness: 0.78,
    });

    this.buildPlinthGantryAndCatenary();
    slots.forEach((slot, index) => {
      this.bays.push(this.buildBay(slot, index));
    });
    this.buildYardLamps();

    this.sun.position.set(-14, 22, 18);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    const half = Math.max(14, this.baseWidth * 0.72);
    Object.assign(this.sun.shadow.camera, { left: -half, right: half, top: 14, bottom: -14, near: 2, far: 72 });
    this.scene.add(this.turntable, this.sun, this.ambient);
  }

  select(index: number) {
    this.selected = index;
  }

  hover(index: number) {
    this.hovered = index;
  }

  setTargetYaw(yaw: number) {
    this.targetYaw = Math.max(-0.55, Math.min(0.55, yaw));
  }

  getTargetYaw(): number {
    return this.targetYaw;
  }

  pick(x: number, y: number): number {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / this.size.width) * 2 - 1, 1 - (y / this.size.height) * 2), this.camera);
    let best = -1;
    let nearest = Infinity;
    this.bays.forEach((bay, index) => {
      const worldBox = bay.bounds.clone().applyMatrix4(this.turntable.matrixWorld);
      const hit = ray.ray.intersectBox(worldBox, new Vector3());
      const dist = hit?.distanceTo(this.camera.position) ?? Infinity;
      if (dist < nearest) {
        best = index;
        nearest = dist;
      }
    });
    return best;
  }

  setNight(night: boolean) {
    this.nightMode = night;
    const mood = night ? NIGHT : DAY;
    this.scene.background = new Color(mood.sky);
    this.scene.fog = new Fog(mood.sky, 36, 95);
    this.sun.intensity = mood.sun;
    this.sun.color.set(mood.sunColor);
    this.ambient.intensity = mood.ambient;
    this.plinthMat.color.set(mood.plinth);
    this.trimMat.color.set(mood.trim);
    this.brassMat.color.set(mood.brass);
    this.windowOff.color.set(mood.windowOff);
    this.windowOn.emissiveIntensity = night ? 2.8 : 1.5;
    for (const mat of this.lampHalos) mat.opacity = mood.lampHalo;
  }

  resize(width: number, height: number) {
    this.size = { width, height };
    this.camera.aspect = width / Math.max(1, height);
    const fitScale = Math.max(1, this.baseWidth / (Math.max(1, this.camera.aspect) * 14));
    this.camera.position.set(this.currentFocusX, 7.2 * fitScale, 15.8 * fitScale);
    this.camera.lookAt(this.currentFocusX * 0.65, 1.35, 0);
    this.camera.updateProjectionMatrix();
  }

  frame(now: number, still: boolean): boolean {
    const dt = still ? 1 : Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const ease = still ? 1 : 1 - Math.exp(-dt * 6);
    const time = now / 1000;
    let moving = false;

    const approach = (value: number, goal: number) => {
      const next = value + (goal - value) * ease;
      if (Math.abs(goal - next) < 0.002) return goal;
      moving = true;
      return next;
    };

    this.currentYaw = approach(this.currentYaw, still ? 0.24 : this.targetYaw);
    this.turntable.rotation.y = this.currentYaw;

    // Smooth camera focus pan toward selected bay (keeps whole diorama comfortably in frame).
    const focusGoal = still ? 0 : (this.bays[this.selected]?.trackX ?? 0) * 0.28;
    const nextFocus = approach(this.currentFocusX, focusGoal);
    if (nextFocus !== this.currentFocusX || moving) {
      this.currentFocusX = nextFocus;
      const fitScale = Math.max(1, this.baseWidth / (Math.max(1, this.camera.aspect) * 14));
      this.camera.position.set(this.currentFocusX, 7.2 * fitScale, 15.8 * fitScale);
      this.camera.lookAt(this.currentFocusX * 0.65, 1.35, 0);
    }

    const baseBeam = this.nightMode ? NIGHT.beam : DAY.beam;
    const shimmer = still ? 1 : 0.92 + Math.sin(time * 2.1) * 0.08;
    this.windowOn.emissiveIntensity = (this.nightMode ? 2.8 : 1.5) * shimmer;

    this.bays.forEach((bay, index) => {
      const active = index === this.selected;
      const isHover = index === this.hovered;
      const goalZ = bay.baseZ + (active ? 0.85 : isHover ? 0.45 : 0);
      bay.currentZ = approach(bay.currentZ, goalZ);
      bay.group.position.z = bay.currentZ;
      const boost = active ? 2.0 : isHover ? 1.2 : 0;
      bay.headlamp.emissiveIntensity = bay.baseGlow + boost;

      const sigPulse = still ? 1 : 0.82 + Math.sin(time * 3.4 + index * 1.1) * 0.18;
      bay.signal.emissiveIntensity = (bay.isComplete ? 2.4 + boost * 0.5 : active ? 1.55 : 0.75) * sigPulse;

      if (bay.beamMat) {
        bay.beamMat.opacity = baseBeam * (active ? 1.55 : isHover ? 1.25 : 0.85);
      }

      if (bay.haloRing) {
        bay.haloRing.rotation.z = still ? 0 : time * 1.2;
        bay.haloRing.position.y = 3.1 + (still ? 0 : Math.sin(time * 2.2 + index) * 0.14);
      }

      // Gentle rising steam puffs on active locomotives (frozen when reduced motion is active).
      for (const puff of bay.puffs) {
        if (!bay.isActive) {
          puff.sprite.material.opacity = 0;
          continue;
        }
        const cycle = still ? puff.phase : (puff.phase + time * puff.speed) % 1;
        puff.sprite.position.set(
          puff.driftX * cycle,
          2.25 + cycle * 2.1,
          2.9 - cycle * 1.65,
        );
        const sc = 0.45 + cycle * 1.15;
        puff.sprite.scale.set(sc, sc, 1);
        puff.sprite.material.opacity = still ? 0.16 * (1 - cycle) : Math.sin(cycle * Math.PI) * 0.3;
      }
    });

    // Keep animating subtle ambient steam/halo/signal pulse cleanly only while active or complete bays exist.
    if (!still && this.bays.some((b) => b.isActive || b.isComplete)) return true;
    return moving;
  }

  dispose() {
    disposeDepotTextures(this.textures);
    this.puffTex.dispose();
    this.contactAoTex.dispose();
  }

  private buildPlinthGantryAndCatenary() {
    const plinthMesh = new Mesh(
      new RoundedBoxGeometry(this.baseWidth, 0.75, DEPOT_TRACK_LENGTH + 2.2, 3, 0.14),
      this.plinthMat,
    );
    plinthMesh.position.set(0, -0.45, 0);
    plinthMesh.castShadow = false;
    plinthMesh.receiveShadow = true;

    const trim = new MeshBuilder();
    const trimBase = new Mesh(
      new RoundedBoxGeometry(this.baseWidth + 0.35, 0.22, DEPOT_TRACK_LENGTH + 2.55, 2, 0.06),
      this.trimMat,
    );
    trimBase.position.set(0, -0.78, 0);
    // Rear architectural depot columns and crossbeam.
    const gantryZ = -DEPOT_TRACK_LENGTH / 2 + 1.05;
    for (const side of [-1, 1]) {
      const colX = side * (this.baseWidth / 2 - 0.85);
      trim.box([0.36, 4.9, 0.36], "#2c3436", [colX, 2.4, gantryZ]);
      // Front overhead catenary mast pillars.
      trim.box([0.24, 4.35, 0.24], "#2c3436", [colX, 2.15, 2.6]);
    }
    trim.box([this.baseWidth - 1.35, 0.42, 0.52], "#2c3436", [0, 4.65, gantryZ]);
    const trimMesh = trim.build(this.trimMat);
    trimMesh.castShadow = true;

    const brass = new MeshBuilder();
    brass.box([this.baseWidth + 0.1, 0.08, 0.12], "#c7972e", [0, -0.1, DEPOT_TRACK_LENGTH / 2 + 1.1]);
    brass.box([this.baseWidth - 1.4, 0.12, 0.58], "#c7972e", [0, 4.92, gantryZ]);
    const brassMesh = brass.build(this.brassMat);

    // Overhead steel catenary crossbeam & horizontal wires.
    const catBar = new Mesh(new RoundedBoxGeometry(this.baseWidth - 1.5, 0.14, 0.14, 2, 0.04), this.steelMat);
    catBar.position.set(0, 4.32, 2.6);
    catBar.castShadow = true;
    this.turntable.add(plinthMesh, trimBase, trimMesh, brassMesh, catBar);
  }

  private buildYardLamps() {
    const poleGeo = new CylinderGeometry(0.055, 0.08, 3.3, 8);
    const armGeo = new BoxGeometry(0.65, 0.06, 0.08);
    const bulbGeo = new SphereGeometry(0.11, 10, 8);
    const bulbMat = new MeshBasicMaterial({ color: "#fff1c2" });
    const halfX = this.baseWidth / 2 - 0.55;
    const positions: readonly [number, number, number][] = [
      [-halfX, 0, DEPOT_TRACK_LENGTH / 2 - 0.8],
      [halfX, 0, DEPOT_TRACK_LENGTH / 2 - 0.8],
      [-halfX, 0, -0.5],
      [halfX, 0, -0.5],
    ];
    for (const [lx, ly, lz] of positions) {
      const sign = lx < 0 ? 1 : -1;
      const pole = new Mesh(poleGeo, this.trimMat);
      pole.position.set(lx, ly + 1.6, lz);
      pole.castShadow = true;
      const arm = new Mesh(armGeo, this.steelMat);
      arm.position.set(lx + sign * 0.28, ly + 3.22, lz);
      const bulb = new Mesh(bulbGeo, bulbMat);
      bulb.position.set(lx + sign * 0.56, ly + 3.12, lz);

      const haloMat = new SpriteMaterial({
        map: this.textures.lampHalo,
        transparent: true,
        opacity: this.nightMode ? NIGHT.lampHalo : DAY.lampHalo,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      this.lampHalos.push(haloMat);
      const halo = new Sprite(haloMat);
      halo.position.copy(bulb.position);
      halo.scale.set(1.85, 1.85, 1);

      this.turntable.add(pole, arm, bulb, halo);
    }
  }

  private buildBay(slot: DepotSlot, index: number): BayVisual {
    const x = slot.trackX;

    // PBR ballast strip.
    const ballastMesh = new Mesh(new BoxGeometry(2.35, 0.12, DEPOT_TRACK_LENGTH), this.ballastMat);
    ballastMesh.position.set(x, -0.02, 0);
    ballastMesh.receiveShadow = true;
    this.turntable.add(ballastMesh);

    // PBR grained oak sleepers.
    const sleeperGeo = new BoxGeometry(1.88, 0.08, 0.24);
    for (let z = -DEPOT_TRACK_LENGTH / 2 + 0.5; z <= DEPOT_TRACK_LENGTH / 2 - 0.5; z += 0.9) {
      const sleeper = new Mesh(sleeperGeo, this.sleeperMat);
      sleeper.position.set(x, 0.05, z);
      sleeper.receiveShadow = true;
      this.turntable.add(sleeper);
    }

    // Brushed steel parallel rail heads.
    const railGeo = new BoxGeometry(0.11, 0.14, DEPOT_TRACK_LENGTH - 0.2);
    for (const railSide of [-0.62, 0.62]) {
      const rail = new Mesh(railGeo, this.steelMat);
      rail.position.set(x + railSide, 0.12, 0);
      rail.receiveShadow = true;
      this.turntable.add(rail);
    }

    // Overhead catenary contact wire + dropper insulators above the track.
    const wire = new Mesh(new BoxGeometry(0.03, 0.03, DEPOT_TRACK_LENGTH - 2), this.catenaryMat);
    wire.position.set(x, 4.18, 0);
    const insulator = new Mesh(new CylinderGeometry(0.06, 0.06, 0.22, 8), this.steelMat);
    insulator.position.set(x, 4.26, 2.6);
    this.turntable.add(wire, insulator);

    // Rear buffer stop and progress pillar housing.
    const track = new MeshBuilder();
    const pillarZ = -DEPOT_TRACK_LENGTH / 2 + 1.05;
    track.box([1.5, 0.42, 0.24], "#30383b", [x, 0.32, pillarZ + 0.85]);
    track.box([0.52, slot.pillarHeight, 0.34], slot.colors.body, [x, slot.pillarHeight / 2, pillarZ]);
    track.box([0.62, 0.12, 0.42], "#f5b700", [x, slot.pillarHeight + 0.06, pillarZ]);
    this.turntable.add(track.build(this.sharedPainted));

    // Crisp numbered bay plaque on the rear gantry crossbeam.
    const plaqueTex = this.textures.bayPlaques[index];
    if (plaqueTex) {
      const plaque = new Mesh(
        new PlaneGeometry(0.95, 0.72),
        new MeshBasicMaterial({ map: plaqueTex }),
      );
      plaque.position.set(x, 4.65, pillarZ + 0.28);
      this.turntable.add(plaque);
    }

    const signalMat = new MeshStandardMaterial({
      color: slot.isComplete ? "#fff0bf" : "#d8ebe6",
      emissive: slot.isComplete ? "#ffc93d" : slot.ratio > 0 ? "#4ec8ab" : "#3a4447",
      emissiveIntensity: slot.isComplete ? 2.4 : 0.75,
      roughness: 0.2,
    });
    const signalBulb = new MeshBuilder().ball(0.2, "#ffffff", [x, 4.18, pillarZ + 0.3]).build(signalMat);
    signalBulb.castShadow = false;
    this.turntable.add(signalBulb);

    // Miniature locomotive + trailing carriage tinted from train-colors.ts.
    const group = new Group();
    group.position.set(x, 0.18, slot.trainZ);

    const train = new MeshBuilder();
    const { body, roof, skirt, line } = slot.colors;
    // Chassis + wheels
    train.box([1.36, 0.26, 7.6], "#23282a", [0, 0.34, 0]);
    for (const wx of [-0.66, 0.66]) {
      for (const wz of [-2.9, -1.6, 1.3, 2.7]) {
        train.tube(0.23, 0.23, 0.12, "#9aa3a6", [wx, 0.22, wz], [0, 0, Math.PI / 2]);
      }
    }
    // Front metallic rail buffers.
    for (const bx of [-0.46, 0.46]) {
      train.tube(0.1, 0.1, 0.26, "#b4bec2", [bx, 0.56, 4.68], [Math.PI / 2, 0, 0]);
    }
    // Locomotive body (front half z > 0)
    train.block([1.56, 1.38, 4.2], body, [0, 1.18, 1.85]);
    // Tapered aerodynamic nose
    train.block([1.48, 0.92, 0.95], body, [0, 0.92, 4.15], [0.22, 0, 0]);
    train.box([1.58, 0.24, 4.3], skirt, [0, 0.56, 1.85]);
    train.box([1.6, 0.12, 4.35], line, [0, 0.74, 1.85]);
    train.block([1.38, 0.22, 3.9], roof, [0, 1.94, 1.72]);
    // Roof exhaust chimney stack.
    train.tube(0.16, 0.2, 0.36, "#2c3235", [0, 2.16, 2.9]);
    // Cab windshield
    train.box([1.22, 0.42, 0.08], "#101a1e", [0, 1.48, 3.97], [-0.18, 0, 0]);

    // Gangway connector + trailing progress carriage (rear half z < 0)
    train.box([1.1, 1.05, 0.45], "#23282a", [0, 1.08, -0.42]);
    train.block([1.56, 1.32, 3.1], body, [0, 1.15, -2.15]);
    train.box([1.58, 0.22, 3.15], skirt, [0, 0.56, -2.15]);
    train.box([1.6, 0.12, 3.18], line, [0, 0.74, -2.15]);
    train.block([1.36, 0.2, 2.9], roof, [0, 1.89, -2.15]);
    group.add(train.build(this.sharedPainted));

    // Soft elliptical contact AO shadow grounding the locomotive on its track bed.
    const bayAo = new Mesh(
      new PlaneGeometry(2.3, 8.8),
      new MeshBasicMaterial({ map: this.contactAoTex, transparent: true, opacity: 0.58, depthWrite: false }),
    );
    bayAo.rotation.x = -Math.PI / 2;
    bayAo.position.set(0, -0.02, 0.35);
    group.add(bayAo);

    // Folded roof pantograph on active/completed locomotives for authentic rail silhouette.
    if (slot.ratio > 0 || slot.isComplete) {
      const pBase = new Mesh(new RoundedBoxGeometry(0.68, 0.06, 0.85, 2, 0.02), this.steelMat);
      pBase.position.set(0, 2.08, 0.95);
      const pShoe = new Mesh(new RoundedBoxGeometry(0.88, 0.04, 0.1, 2, 0.015), this.steelMat);
      pShoe.position.set(0, 2.42, 0.95);
      const armGeo = new BoxGeometry(0.04, 0.42, 0.04);
      const armA = new Mesh(armGeo, this.steelMat);
      armA.position.set(0, 2.25, 1.12);
      armA.rotation.x = 0.65;
      const armB = new Mesh(armGeo, this.steelMat);
      armB.position.set(0, 2.25, 0.78);
      armB.rotation.x = -0.65;
      group.add(pBase, pShoe, armA, armB);
    }

    // Illuminated windows proportional to real course completion (0..4 per side).
    const litBuilder = new MeshBuilder();
    const darkBuilder = new MeshBuilder();
    const windowZs = [2.75, 1.35, -1.4, -2.75];
    windowZs.forEach((wz, wi) => {
      const target = wi < slot.litWindows ? litBuilder : darkBuilder;
      for (const side of [-1, 1]) {
        target.box([0.06, 0.36, 0.72], "#ffffff", [side * 0.78, 1.3, wz]);
      }
    });
    if (slot.litWindows > 0) {
      const litMesh = litBuilder.build(this.windowOn);
      litMesh.castShadow = false;
      group.add(litMesh);
    }
    if (slot.litWindows < windowZs.length) {
      const darkMesh = darkBuilder.build(this.windowOff);
      darkMesh.castShadow = false;
      group.add(darkMesh);
    }

    // Twin headlamps at the front nose + translucent volumetric beam for active trains.
    const headlampMat = new MeshStandardMaterial({
      color: "#fff5d6",
      emissive: "#ffc93d",
      emissiveIntensity: slot.headlampGlow,
      roughness: 0.15,
    });
    const lamps = new MeshBuilder();
    for (const side of [-0.42, 0.42]) {
      lamps.ball(0.11, "#fff5d6", [side, 0.86, 4.56]);
    }
    const lampMesh = lamps.build(headlampMat);
    lampMesh.castShadow = false;
    group.add(lampMesh);

    let beamMat: MeshBasicMaterial | null = null;
    if (slot.ratio > 0) {
      const beamGeo = new ConeGeometry(0.95, 3.6, 18, 1, true);
      beamGeo.translate(0, -1.8, 0);
      beamMat = new MeshBasicMaterial({
        color: "#ffd97d",
        transparent: true,
        opacity: this.nightMode ? NIGHT.beam : DAY.beam,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      const beam = new Mesh(beamGeo, beamMat);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(0, 0.86, 4.65);
      group.add(beam);
    }

    // Hovering golden laurel/status halo ring above completed roadmaps.
    let haloRing: Mesh | null = null;
    if (slot.isComplete) {
      haloRing = new Mesh(new TorusGeometry(0.68, 0.065, 10, 28), this.haloRingMat);
      haloRing.position.set(0, 3.1, 1.85);
      haloRing.rotation.x = Math.PI / 2;
      group.add(haloRing);
    }

    // 5 pooled animated rising steam puffs above active locomotives.
    const puffs: SteamPuff[] = Array.from({ length: 5 }, (_, pi) => {
      const mat = new SpriteMaterial({
        map: this.puffTex,
        color: "#efeae0",
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new Sprite(mat);
      group.add(sprite);
      return {
        sprite,
        phase: pi / 5,
        speed: 0.42 + (pi % 3) * 0.07,
        driftX: (pi % 2 === 0 ? 1 : -1) * 0.22,
      };
    });

    this.turntable.add(group);
    const bounds = new Box3(
      new Vector3(x - 1.1, 0, slot.trainZ - 4.2),
      new Vector3(x + 1.1, 2.8, slot.trainZ + 4.8),
    );
    return {
      group,
      bounds,
      headlamp: headlampMat,
      signal: signalMat,
      beamMat,
      haloRing,
      puffs,
      baseGlow: slot.headlampGlow,
      baseZ: slot.trainZ,
      currentZ: slot.trainZ,
      isComplete: slot.isComplete,
      isActive: slot.ratio > 0,
      trackX: x,
    };
  }
}

export function startDepotScene({
  canvas,
  slots,
  selected,
  onSelect,
  onLost,
}: {
  canvas: HTMLCanvasElement;
  slots: readonly DepotSlot[];
  selected: number;
  onSelect: (index: number) => void;
  onLost: () => void;
}) {
  const world = new DepotScene(slots);
  world.select(selected);
  const stage = startStage(canvas, world, onLost);

  let dragging = false;
  let dragStartX = 0;
  let dragStartYaw = world.getTargetYaw();

  const onPointerDown = (event: PointerEvent) => {
    dragging = true;
    dragStartX = event.clientX;
    dragStartYaw = world.getTargetYaw();
    canvas.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (dragging) {
      const dx = event.clientX - dragStartX;
      world.setTargetYaw(dragStartYaw + dx * 0.006);
      stage.redraw();
      return;
    }
    const hit = world.pick(event.offsetX, event.offsetY);
    world.hover(hit);
    canvas.dataset.over = String(hit >= 0);
    stage.redraw();
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (Math.abs(event.clientX - dragStartX) < 5) {
      const hit = world.pick(event.offsetX, event.offsetY);
      if (hit >= 0) onSelect(hit);
    }
  };
  const onPointerLeave = () => {
    dragging = false;
    world.hover(-1);
    canvas.dataset.over = "false";
    stage.redraw();
  };

  canvas.addEventListener("pointerdown", onPointerDown, { signal: stage.signal });
  canvas.addEventListener("pointermove", onPointerMove, { signal: stage.signal });
  canvas.addEventListener("pointerup", onPointerUp, { signal: stage.signal });
  canvas.addEventListener("pointercancel", onPointerLeave, { signal: stage.signal });
  canvas.addEventListener("pointerleave", onPointerLeave, { signal: stage.signal });

  return {
    select(index: number) {
      world.select(index);
      stage.redraw();
    },
    stop() {
      world.dispose();
      stage.stop();
    },
  };
}
