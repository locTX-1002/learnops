import {
  Box3,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import { MeshBuilder } from "@/features/journey/journey-mesh";
import { startStage, type StageScene } from "@/features/journey/stage";
import { DEPOT_TRACK_GAP, DEPOT_TRACK_LENGTH, type DepotSlot } from "./depot-layout";

const DAY = {
  sky: "#e6ece8",
  sun: 3.1,
  sunColor: "#fff1d6",
  ambient: 1.85,
  plinth: "#cfd6d1",
  trim: "#2c3436",
  brass: "#c7972e",
  rail: "#7b8486",
  sleeper: "#6e4f38",
  lampOff: "#232a2d",
  windowOff: "#1c2428",
};

const NIGHT = {
  sky: "#14191c",
  sun: 1.15,
  sunColor: "#a8c1e8",
  ambient: 0.9,
  plinth: "#252b2e",
  trim: "#111517",
  brass: "#f5b700",
  rail: "#6e797d",
  sleeper: "#473527",
  lampOff: "#181d20",
  windowOff: "#141a1d",
};

interface BayVisual {
  group: Group;
  bounds: Box3;
  headlamp: MeshStandardMaterial;
  signal: MeshStandardMaterial;
  baseGlow: number;
  baseZ: number;
  currentZ: number;
  isComplete: boolean;
}

class DepotScene implements StageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.5, 160);
  private readonly turntable = new Group();
  private readonly bays: BayVisual[] = [];
  private readonly sun = new DirectionalLight();
  private readonly ambient = new HemisphereLight("#ffffff", "#6f6a60");
  private readonly sharedPainted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.12 });
  private readonly windowOff = new MeshStandardMaterial({ color: DAY.windowOff, roughness: 0.25, metalness: 0.4 });
  private readonly windowOn = new MeshStandardMaterial({
    color: "#fff2cc",
    emissive: "#ffc93d",
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  private readonly plinthMat = new MeshStandardMaterial({ color: DAY.plinth, roughness: 0.82 });
  private readonly trimMat = new MeshStandardMaterial({ color: DAY.trim, roughness: 0.55, metalness: 0.35 });
  private readonly brassMat = new MeshStandardMaterial({ color: DAY.brass, roughness: 0.32, metalness: 0.72 });
  private selected = 0;
  private hovered = -1;
  private targetYaw = 0.24;
  private currentYaw = 0.24;
  private last = 0;
  private size = { width: 1, height: 1 };
  private readonly baseWidth: number;

  constructor(private readonly slots: readonly DepotSlot[]) {
    this.baseWidth = Math.max(8, slots.length * DEPOT_TRACK_GAP + 3.4);
    this.buildPlinthAndGantry();
    for (const slot of slots) {
      this.bays.push(this.buildBay(slot));
    }
    this.sun.position.set(-14, 22, 18);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.08;
    const half = Math.max(14, this.baseWidth * 0.7);
    Object.assign(this.sun.shadow.camera, { left: -half, right: half, top: 14, bottom: -14, near: 2, far: 70 });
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
    this.windowOn.emissiveIntensity = night ? 2.8 : 1.4;
  }

  resize(width: number, height: number) {
    this.size = { width, height };
    this.camera.aspect = width / Math.max(1, height);
    const fitScale = Math.max(1, this.baseWidth / (Math.max(1, this.camera.aspect) * 14));
    this.camera.position.set(0, 7.2 * fitScale, 15.8 * fitScale);
    this.camera.lookAt(0, 1.35, 0);
    this.camera.updateProjectionMatrix();
  }

  frame(now: number, still: boolean): boolean {
    const dt = still ? 1 : Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const ease = still ? 1 : 1 - Math.exp(-dt * 6);
    let moving = false;

    const approach = (value: number, goal: number) => {
      const next = value + (goal - value) * ease;
      if (Math.abs(goal - next) < 0.002) return goal;
      moving = true;
      return next;
    };

    this.currentYaw = approach(this.currentYaw, still ? 0.24 : this.targetYaw);
    this.turntable.rotation.y = this.currentYaw;

    this.bays.forEach((bay, index) => {
      const active = index === this.selected;
      const isHover = index === this.hovered;
      const goalZ = bay.baseZ + (active ? 0.85 : isHover ? 0.45 : 0);
      bay.currentZ = approach(bay.currentZ, goalZ);
      bay.group.position.z = bay.currentZ;
      const boost = active ? 2.0 : isHover ? 1.2 : 0;
      bay.headlamp.emissiveIntensity = bay.baseGlow + boost;
      bay.signal.emissiveIntensity = bay.isComplete ? 2.4 + boost * 0.5 : active ? 1.5 : 0.7;
    });

    return moving;
  }

  private buildPlinthAndGantry() {
    const plinth = new MeshBuilder();
    plinth.block([this.baseWidth, 0.75, DEPOT_TRACK_LENGTH + 2.2], "#d8ded9", [0, -0.45, 0]);
    const plinthMesh = plinth.build(this.plinthMat);
    plinthMesh.castShadow = false;
    plinthMesh.receiveShadow = true;

    const trim = new MeshBuilder();
    trim.box([this.baseWidth + 0.35, 0.22, DEPOT_TRACK_LENGTH + 2.55], "#2c3436", [0, -0.78, 0]);
    // Rear architectural depot columns and crossbeam.
    const gantryZ = -DEPOT_TRACK_LENGTH / 2 + 1.05;
    for (const side of [-1, 1]) {
      const colX = side * (this.baseWidth / 2 - 0.85);
      trim.box([0.36, 4.8, 0.36], "#2c3436", [colX, 2.35, gantryZ]);
    }
    trim.box([this.baseWidth - 1.35, 0.42, 0.52], "#2c3436", [0, 4.65, gantryZ]);
    const trimMesh = trim.build(this.trimMat);

    const brass = new MeshBuilder();
    brass.box([this.baseWidth + 0.1, 0.08, 0.12], "#c7972e", [0, -0.1, DEPOT_TRACK_LENGTH / 2 + 1.1]);
    brass.box([this.baseWidth - 1.4, 0.12, 0.58], "#c7972e", [0, 4.92, gantryZ]);
    const brassMesh = brass.build(this.brassMat);
    this.turntable.add(plinthMesh, trimMesh, brassMesh);
  }

  private buildBay(slot: DepotSlot): BayVisual {
    const track = new MeshBuilder();
    const x = slot.trackX;
    // Ballast bed, sleepers, and parallel steel rails.
    track.box([2.35, 0.12, DEPOT_TRACK_LENGTH], "#8b8e89", [x, -0.02, 0]);
    for (let z = -DEPOT_TRACK_LENGTH / 2 + 0.5; z <= DEPOT_TRACK_LENGTH / 2 - 0.5; z += 0.9) {
      track.box([1.85, 0.08, 0.22], "#6e4f38", [x, 0.05, z]);
    }
    for (const railSide of [-0.62, 0.62]) {
      track.box([0.1, 0.14, DEPOT_TRACK_LENGTH - 0.2], "#8f989a", [x + railSide, 0.12, 0]);
    }
    // Rear buffer stop and progress pillar housing.
    const pillarZ = -DEPOT_TRACK_LENGTH / 2 + 1.05;
    track.box([1.5, 0.42, 0.24], "#30383b", [x, 0.32, pillarZ + 0.85]);
    track.box([0.52, slot.pillarHeight, 0.34], slot.colors.body, [x, slot.pillarHeight / 2, pillarZ]);
    track.box([0.62, 0.12, 0.42], "#f5b700", [x, slot.pillarHeight + 0.06, pillarZ]);
    const trackMesh = track.build(this.sharedPainted);
    this.turntable.add(trackMesh);

    const signalMat = new MeshStandardMaterial({
      color: slot.isComplete ? "#fff0bf" : "#d8ebe6",
      emissive: slot.isComplete ? "#ffc93d" : slot.ratio > 0 ? "#4ec8ab" : "#3a4447",
      emissiveIntensity: slot.isComplete ? 2.4 : 0.7,
      roughness: 0.25,
    });
    const signalBulb = new MeshBuilder().ball(0.2, "#ffffff", [x, 4.3, pillarZ + 0.3]).build(signalMat);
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
    // Locomotive body (front half z > 0)
    train.block([1.56, 1.38, 4.2], body, [0, 1.18, 1.85]);
    // Tapered aerodynamic nose
    train.block([1.48, 0.92, 0.95], body, [0, 0.92, 4.15], [0.22, 0, 0]);
    train.box([1.58, 0.24, 4.3], skirt, [0, 0.56, 1.85]);
    train.box([1.6, 0.12, 4.35], line, [0, 0.74, 1.85]);
    train.block([1.38, 0.22, 3.9], roof, [0, 1.94, 1.72]);
    // Cab windshield
    train.box([1.22, 0.42, 0.08], "#101a1e", [0, 1.48, 3.97], [-0.18, 0, 0]);

    // Gangway connector + trailing progress carriage (rear half z < 0)
    train.box([1.1, 1.05, 0.45], "#23282a", [0, 1.08, -0.42]);
    train.block([1.56, 1.32, 3.1], body, [0, 1.15, -2.15]);
    train.box([1.58, 0.22, 3.15], skirt, [0, 0.56, -2.15]);
    train.box([1.6, 0.12, 3.18], line, [0, 0.74, -2.15]);
    train.block([1.36, 0.2, 2.9], roof, [0, 1.89, -2.15]);
    group.add(train.build(this.sharedPainted));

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

    // Twin headlamps at the front nose.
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

    this.turntable.add(group);
    const bounds = new Box3(
      new Vector3(x - 1.1, 0, slot.trainZ - 4.2),
      new Vector3(x + 1.1, 2.6, slot.trainZ + 4.8),
    );
    return {
      group,
      bounds,
      headlamp: headlampMat,
      signal: signalMat,
      baseGlow: slot.headlampGlow,
      baseZ: slot.trainZ,
      currentZ: slot.trainZ,
      isComplete: slot.isComplete,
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
    stop: stage.stop,
  };
}
