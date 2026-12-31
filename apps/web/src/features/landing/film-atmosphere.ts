// Procedural 3D dawn atmosphere actors: rolling cloud sea, sunrise god-rays, and flapping birds.
// Pure Three.js helpers — zero React dependencies, zero external image assets.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from "three";
import { createVolumetricCone, type VolumetricBeam } from "./film-stage";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Procedural painterly multi-lobe cloud puff texture with warm top lighting and cool shadowed base. */
function makeCloudTexture(warmTop: string, midTone: string, coolBase: string, seed: number): CanvasTexture {
  const rng = mulberry32(seed);
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);

  // Build organic cloud silhouette from 16 soft overlapping puffs with bright silver-lining crest.
  for (let i = 0; i < 16; i++) {
    const cx = 64 + rng() * 128;
    const cy = 96 + (rng() - 0.5) * 58;
    const r = 34 + rng() * 44;
    const grad = ctx.createRadialGradient(cx, cy - r * 0.34, r * 0.06, cx, cy, r);
    const isUpper = cy < 108;
    const col = isUpper ? warmTop : cy > 116 ? coolBase : midTone;
    grad.addColorStop(0.0, `${isUpper ? "#fffaf0" : col}${isUpper ? "eb" : "b8"}`);
    grad.addColorStop(0.32, `${col}${isUpper ? "c8" : "82"}`);
    grad.addColorStop(0.68, `${midTone}44`);
    grad.addColorStop(1.0, `${coolBase}00`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle sunlit golden-silver rim highlight along the top cloud ridge.
  for (let i = 0; i < 6; i++) {
    const rx = 74 + rng() * 108;
    const ry = 76 + rng() * 24;
    const rr = 22 + rng() * 24;
    const rim = ctx.createRadialGradient(rx, ry - rr * 0.3, 2, rx, ry, rr);
    rim.addColorStop(0.0, "rgba(255, 252, 236, 0.55)");
    rim.addColorStop(0.5, "rgba(255, 232, 184, 0.18)");
    rim.addColorStop(1.0, "rgba(255, 224, 172, 0)");
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft outer vignette mask guarantees zero hard sprite edges.
  ctx.globalCompositeOperation = "destination-in";
  const mask = ctx.createRadialGradient(128, 128, 22, 128, 128, 122);
  mask.addColorStop(0.0, "rgba(255,255,255,1)");
  mask.addColorStop(0.62, "rgba(255,255,255,0.88)");
  mask.addColorStop(1.0, "rgba(255,255,255,0)");
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "source-over";

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface CloudPuff {
  sprite: Sprite;
  mat: SpriteMaterial;
  tier: "sea" | "gate" | "horizon";
  baseX: number;
  baseY: number;
  baseZ: number;
  baseSX: number;
  baseSY: number;
  baseOpacity: number;
  side: -1 | 0 | 1;
  driftSpeed: number;
  phase: number;
}

export interface CloudSea {
  group: Group;
  update: (time: number, still: boolean, partFactor: number, morningFactor: number) => void;
}

/** 3-tier real-time 3D volumetric cloud sea that drifts continuously and parts around the camera. */
export function createCloudSea(): CloudSea {
  const rng = mulberry32(4207);
  const group = new Group();
  const puffs: CloudPuff[] = [];

  const warmCloudTex = makeCloudTexture("#fff1d6", "#f2c6a6", "#6a6585", 101);
  const softMistTex = makeCloudTexture("#ffe6c7", "#d9b9ad", "#4c5772", 209);

  const seaColorDawn = new Color("#ffd4a8");
  const seaColorMorning = new Color("#ffe3b5");
  const gateColorDawn = new Color("#ffe5cc");
  const gateColorMorning = new Color("#f2d9b8");
  const horizonColorDawn = new Color("#ffb882");
  const horizonColorMorning = new Color("#ffd996");

  // Tier A: Vast rolling sea of clouds beneath the elevated viaduct (38 billowing clusters).
  for (let i = 0; i < 38; i++) {
    const isOuter = i >= 18;
    const x = isOuter ? (i % 2 === 0 ? -1 : 1) * (10 + rng() * 44) : (rng() - 0.5) * 42;
    const y = -3.8 + rng() * 2.5 - (Math.abs(x) < 6 ? 0.9 : 0);
    const z = 32 - rng() * 195;
    const sx = 18 + rng() * 22;
    const sy = 6.5 + rng() * 5.8;
    const op = 0.42 + rng() * 0.28;
    const mat = new SpriteMaterial({
      map: i % 3 === 0 ? softMistTex : warmCloudTex,
      color: seaColorDawn.clone(),
      transparent: true,
      opacity: op,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    sprite.renderOrder = -2;
    group.add(sprite);
    puffs.push({
      sprite,
      mat,
      tier: "sea",
      baseX: x,
      baseY: y,
      baseZ: z,
      baseSX: sx,
      baseSY: sy,
      baseOpacity: op,
      side: x < 0 ? -1 : 1,
      driftSpeed: 0.45 + rng() * 0.65,
      phase: rng() * Math.PI * 2,
    });
  }

  // Tier B: Foreground & corridor parting cloud gate (24 banks opening smoothly around camera/rails).
  for (let i = 0; i < 24; i++) {
    const isCenterVeil = i < 8;
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const x = isCenterVeil ? side * (1.2 + rng() * 3.8) : side * (4.6 + rng() * 16.5);
    const y = isCenterVeil ? 1.8 + rng() * 4.2 : -0.3 + rng() * 5.0;
    const z = isCenterVeil ? 14 - i * 5.2 - rng() * 3.0 : 12 - rng() * 68;
    const sx = isCenterVeil ? 11 + rng() * 7 : 12 + rng() * 11;
    const sy = isCenterVeil ? 5.2 + rng() * 2.8 : 4.8 + rng() * 4.0;
    const op = isCenterVeil ? 0.56 : 0.4 + rng() * 0.24;
    const mat = new SpriteMaterial({
      map: isCenterVeil ? softMistTex : warmCloudTex,
      color: gateColorDawn.clone(),
      transparent: true,
      opacity: op,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    sprite.renderOrder = isCenterVeil ? 2 : -1;
    group.add(sprite);
    puffs.push({
      sprite,
      mat,
      tier: "gate",
      baseX: x,
      baseY: y,
      baseZ: z,
      baseSX: sx,
      baseSY: sy,
      baseOpacity: op,
      side,
      driftSpeed: 0.55 + rng() * 0.7,
      phase: rng() * Math.PI * 2,
    });
  }

  // Tier C: Distant sunlit sunrise horizon banks framing the rising sun disc (16 wide shelves).
  for (let i = 0; i < 16; i++) {
    const x = (rng() - 0.5) * 145;
    const y = 3.5 + rng() * 15.5;
    const z = -62 - rng() * 92;
    const sx = 34 + rng() * 38;
    const sy = 9.0 + rng() * 8.5;
    const op = 0.34 + rng() * 0.24;
    const mat = new SpriteMaterial({
      map: warmCloudTex,
      color: horizonColorDawn.clone(),
      transparent: true,
      opacity: op,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    sprite.renderOrder = -4;
    group.add(sprite);
    puffs.push({
      sprite,
      mat,
      tier: "horizon",
      baseX: x,
      baseY: y,
      baseZ: z,
      baseSX: sx,
      baseSY: sy,
      baseOpacity: op,
      side: x < 0 ? -1 : 1,
      driftSpeed: 0.28 + rng() * 0.36,
      phase: rng() * Math.PI * 2,
    });
  }

  function update(time: number, still: boolean, partFactor: number, morningFactor: number) {
    const t = still ? 0 : time;
    const part = clamp01(partFactor);
    const morn = clamp01(morningFactor);

    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i]!;
      const bobY = Math.sin(t * 0.38 + p.phase) * 0.42;
      const breath = 1 + Math.sin(t * 0.27 + p.phase * 1.3) * 0.045;
      const driftX = ((p.baseX + t * p.driftSpeed * 0.65 + 75) % 150) - 75;

      if (p.tier === "sea") {
        p.sprite.position.set(p.baseX + Math.sin(t * 0.16 + p.phase) * 2.2, p.baseY + bobY, p.baseZ);
        p.sprite.scale.set(p.baseSX * breath, p.baseSY * breath, 1);
        p.mat.color.copy(seaColorDawn).lerp(seaColorMorning, morn);
        p.mat.opacity = p.baseOpacity * lerp(1.0, 0.78, morn);
      } else if (p.tier === "gate") {
        // Part outward dramatically from the center rail corridor as camera descends in Shot 2/3.
        const pushOut = p.side * part * (Math.abs(p.baseX) < 5.5 ? 10.5 : 4.2);
        const dropY = -part * 1.35;
        p.sprite.position.set(
          p.baseX + pushOut + Math.sin(t * 0.28 + p.phase) * 0.85,
          p.baseY + bobY * 0.65 + dropY,
          p.baseZ + (still ? 0 : Math.cos(t * 0.2 + p.phase) * 0.9),
        );
        p.sprite.scale.set(p.baseSX * breath, p.baseSY * breath, 1);
        p.mat.color.copy(gateColorDawn).lerp(gateColorMorning, morn);
        const veilFade = Math.abs(p.baseX) < 5.5 ? lerp(1.0, 0.08, part) : lerp(0.92, 0.36, part);
        p.mat.opacity = p.baseOpacity * veilFade;
      } else {
        p.sprite.position.set(driftX, p.baseY + bobY * 0.8, p.baseZ);
        p.sprite.scale.set(p.baseSX * breath, p.baseSY * breath, 1);
        p.mat.color.copy(horizonColorDawn).lerp(horizonColorMorning, morn);
        p.mat.opacity = p.baseOpacity * lerp(1.0, 0.72, morn);
      }
    }
  }

  return { group, update };
}

export interface SunriseRig {
  group: Group;
  update: (time: number, still: boolean, climbProgress: number, rayVisibility: number) => void;
}

/** Rising 3D sun disc, additive solar corona, and 5 sweeping crepuscular god-ray shafts. */
export function createSunriseRig(): SunriseRig {
  const group = new Group();

  // Procedural solar corona halo sprite.
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  grad.addColorStop(0.0, "rgba(255,250,224,1.0)");
  grad.addColorStop(0.22, "rgba(255,214,122,0.85)");
  grad.addColorStop(0.55, "rgba(255,152,72,0.28)");
  grad.addColorStop(1.0, "rgba(255,112,52,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const coronaTex = new CanvasTexture(c);
  coronaTex.colorSpace = SRGBColorSpace;

  const coronaMat = new SpriteMaterial({
    map: coronaTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const corona = new Sprite(coronaMat);
  corona.scale.set(82, 82, 1);
  corona.renderOrder = -6;

  // Layered soft glowing solar core sprite (zero hard circle edges, zero polygon seams).
  const coreC = document.createElement("canvas");
  coreC.width = coreC.height = 256;
  const cctx = coreC.getContext("2d")!;
  const cgrad = cctx.createRadialGradient(128, 128, 6, 128, 128, 126);
  cgrad.addColorStop(0.0, "rgba(255,253,240,1.0)");
  cgrad.addColorStop(0.18, "rgba(255,232,164,0.94)");
  cgrad.addColorStop(0.38, "rgba(255,176,96,0.48)");
  cgrad.addColorStop(0.68, "rgba(255,124,68,0.12)");
  cgrad.addColorStop(1.0, "rgba(255,112,52,0)");
  cctx.fillStyle = cgrad;
  cctx.fillRect(0, 0, 256, 256);
  const coreTex = new CanvasTexture(coreC);
  coreTex.colorSpace = SRGBColorSpace;
  const sunCoreMat = new SpriteMaterial({
    map: coreTex,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const sunCore = new Sprite(sunCoreMat);
  sunCore.scale.set(42, 42, 1);
  sunCore.renderOrder = -6;

  group.add(sunCore, corona);

  // 5 angled 3D volumetric god-ray cones fanning softly across the cloud sea.
  const rays: { beam: VolumetricBeam; baseRotZ: number; baseOpacity: number; phase: number }[] = [];
  const rayConfigs = [
    { x: -24, rotZ: -0.52, radius: 14, len: 120, op: 0.11 },
    { x: -10, rotZ: -0.24, radius: 17, len: 132, op: 0.14 },
    { x: 4, rotZ: 0.06, radius: 20, len: 136, op: 0.15 },
    { x: 16, rotZ: 0.34, radius: 15, len: 124, op: 0.12 },
    { x: 28, rotZ: 0.58, radius: 13, len: 110, op: 0.09 },
  ];
  rayConfigs.forEach((cfg, i) => {
    const beam = createVolumetricCone(cfg.radius, cfg.len, "#ffd98c", 3.1);
    beam.mesh.position.set(cfg.x * 0.45, -1.5, -2.5);
    beam.mesh.rotation.x = 0.72;
    beam.mesh.rotation.z = cfg.rotZ;
    beam.uniforms.uOpacity.value = cfg.op;
    beam.mesh.renderOrder = -5;
    group.add(beam.mesh);
    rays.push({ beam, baseRotZ: cfg.rotZ, baseOpacity: cfg.op, phase: i * 1.15 });
  });

  group.position.set(0, 8.5, -148);

  function update(time: number, still: boolean, climbProgress: number, rayVisibility: number) {
    const t = still ? 0 : time;
    const climb = clamp01(climbProgress);
    group.position.set(lerp(-3.5, 4.0, climb), lerp(7.2, 18.5, climb), -148);
    const pulse = 1 + Math.sin(t * 0.65) * 0.04;
    sunCore.scale.set(42 * pulse, 42 * pulse, 1);
    corona.scale.set(96 * pulse, 96 * pulse, 1);

    rays.forEach((r) => {
      r.beam.mesh.rotation.z = r.baseRotZ + Math.sin(t * 0.24 + r.phase) * 0.045;
      const shimmer = 0.85 + Math.sin(t * 0.52 + r.phase) * 0.15;
      r.beam.uniforms.uOpacity.value = r.baseOpacity * shimmer * clamp01(rayVisibility);
    });
  }

  return { group, update };
}

export interface MountainRanges {
  group: Group;
  update: (morningFactor: number, stationFactor: number) => void;
}

/** Three layered parallax mountain ridges framing the sunrise horizon with atmospheric perspective. */
export function createMountainRanges(): MountainRanges {
  const group = new Group();
  const configs = [
    { z: -112, baseY: -6.5, width: 220, height: 15, seed: 511, colDawn: "#3e2d48", colMorn: "#3f3854", colStn: "#3b2c32", op: 0.92 },
    { z: -136, baseY: -5.5, width: 260, height: 22, seed: 643, colDawn: "#563854", colMorn: "#594862", colStn: "#523a39", op: 0.84 },
    { z: -162, baseY: -4.2, width: 310, height: 29, seed: 809, colDawn: "#7e4d5e", colMorn: "#86626a", colStn: "#765344", op: 0.72 },
  ] as const;

  const layers = configs.map((cfg) => {
    const rng = mulberry32(cfg.seed);
    const segs = 48;
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const x = (u - 0.5) * cfg.width;
      // Keep a gentle valley pass right near x = 0 so the viaduct & rising sun shine clearly!
      const valley = 0.28 + 0.72 * Math.min(1, Math.abs(u - 0.5) * 3.2);
      const ridge =
        (0.45 + 0.35 * Math.sin(u * Math.PI * 5 + cfg.seed) + 0.22 * Math.cos(u * Math.PI * 13 + rng() * 0.9) + rng() * 0.14) *
        cfg.height *
        valley;
      const topY = cfg.baseY + Math.max(1.2, ridge);

      const vTop = i * 2;
      const vBot = vTop + 1;
      positions[vTop * 3] = x;
      positions[vTop * 3 + 1] = topY;
      positions[vTop * 3 + 2] = cfg.z;
      positions[vBot * 3] = x;
      positions[vBot * 3 + 1] = cfg.baseY - 12;
      positions[vBot * 3 + 2] = cfg.z;

      if (i < segs) {
        const a = vTop;
        const b = vBot;
        const c = vTop + 2;
        const d = vBot + 2;
        indices.push(a, b, c, c, b, d);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new MeshBasicMaterial({
      color: cfg.colDawn,
      transparent: true,
      opacity: cfg.op,
      depthWrite: false,
      side: DoubleSide,
    });
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = -5;
    group.add(mesh);

    return {
      mat,
      dawn: new Color(cfg.colDawn),
      morn: new Color(cfg.colMorn),
      stn: new Color(cfg.colStn),
    };
  });

  function update(morningFactor: number, stationFactor: number) {
    const m = clamp01(morningFactor);
    const s = clamp01(stationFactor);
    for (const layer of layers) {
      layer.mat.color.copy(layer.dawn).lerp(layer.morn, m).lerp(layer.stn, s);
    }
  }

  return { group, update };
}

interface MistStreak {
  sprite: Sprite;
  mat: SpriteMaterial;
  x: number;
  y: number;
  z: number;
  speed: number;
  baseSX: number;
  baseSY: number;
}

export interface MistRush {
  group: Group;
  update: (dt: number, still: boolean, intensity: number) => void;
}

/** Fast wispy mist streaks sweeping past the lens during the Shot 2 to Shot 3 dive. */
export function createMistRush(): MistRush {
  const rng = mulberry32(7331);
  const group = new Group();
  const streakTex = makeCloudTexture("#fff0dc", "#e8ccb8", "#7b7491", 907);
  const streaks: MistStreak[] = [];

  for (let i = 0; i < 14; i++) {
    const mat = new SpriteMaterial({
      map: streakTex,
      color: "#ffe8cc",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (3.2 + rng() * 9.5);
    const y = 0.6 + rng() * 5.2;
    const z = -12 + rng() * 32;
    const baseSX = 4.6 + rng() * 5.2;
    const baseSY = 1.15 + rng() * 1.4;
    sprite.position.set(x, y, z);
    sprite.scale.set(baseSX, baseSY, 1);
    sprite.renderOrder = 3;
    group.add(sprite);
    streaks.push({
      sprite,
      mat,
      x,
      y,
      z,
      speed: 24 + rng() * 18,
      baseSX,
      baseSY,
    });
  }

  function update(dt: number, still: boolean, intensity: number) {
    const amp = still ? 0 : clamp01(intensity);
    group.visible = amp > 0.02;
    if (!group.visible) return;
    for (const s of streaks) {
      s.z += s.speed * dt;
      if (s.z > 24) {
        s.z = -18;
      }
      s.sprite.position.set(s.x, s.y, s.z);
      s.sprite.scale.set(s.baseSX * (1 + amp * 0.4), s.baseSY, 1);
      const fade = Math.sin(clamp01((s.z + 18) / 42) * Math.PI);
      s.mat.opacity = 0.24 * amp * fade;
    }
  }

  return { group, update };
}

interface BirdActor {
  root: Group;
  leftWing: Mesh;
  rightWing: Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  speed: number;
  flapSpeed: number;
  phase: number;
}

export interface MorningBirds {
  group: Group;
  update: (time: number, still: boolean, alpha: number) => void;
}

/** Flock of 7 articulated 3D flapping silhouetted birds soaring across the sunrise sky. */
export function createMorningBirds(): MorningBirds {
  const rng = mulberry32(9913);
  const group = new Group();
  const birds: BirdActor[] = [];

  const wingGeo = new BufferGeometry();
  // Clean tapered airfoil wing extending outward along +X from spine origin.
  wingGeo.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        0, 0, -0.18,
        0.92, 0.06, 0.16,
        0, 0, 0.22,
      ]),
      3,
    ),
  );
  wingGeo.computeVertexNormals();

  const bodyGeo = new BufferGeometry();
  bodyGeo.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        0, 0.03, -0.34,
        -0.08, 0, 0.05,
        0.08, 0, 0.05,
        0, 0, 0.36,
        0.08, 0, 0.05,
        -0.08, 0, 0.05,
      ]),
      3,
    ),
  );
  bodyGeo.computeVertexNormals();

  const birdMat = new MeshBasicMaterial({
    color: "#221821",
    side: DoubleSide,
    transparent: true,
    opacity: 0.88,
  });

  for (let i = 0; i < 7; i++) {
    const root = new Group();
    const leftWing = new Mesh(wingGeo, birdMat);
    leftWing.scale.x = -1;
    const rightWing = new Mesh(wingGeo, birdMat);
    const body = new Mesh(bodyGeo, birdMat);
    root.add(body, leftWing, rightWing);
    const sc = 0.65 + rng() * 0.55;
    root.scale.setScalar(sc);
    const baseX = -22 + rng() * 44;
    const baseY = 7.8 + rng() * 7.2;
    const baseZ = -26 - rng() * 48;
    root.position.set(baseX, baseY, baseZ);
    group.add(root);

    birds.push({
      root,
      leftWing,
      rightWing,
      baseX,
      baseY,
      baseZ,
      speed: 2.2 + rng() * 1.4,
      flapSpeed: 5.2 + rng() * 2.2,
      phase: rng() * Math.PI * 2,
    });
  }

  function update(time: number, still: boolean, alpha: number) {
    const t = still ? 0.4 : time;
    birdMat.opacity = 0.88 * clamp01(alpha);
    group.visible = alpha > 0.02;
    if (!group.visible) return;

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]!;
      const flap = Math.sin(t * b.flapSpeed + b.phase) * 0.58 + 0.08;
      b.leftWing.rotation.z = -flap;
      b.rightWing.rotation.z = flap;
      const x = ((b.baseX + t * b.speed + 36) % 72) - 36;
      const y = b.baseY + Math.sin(t * 0.8 + b.phase) * 0.72;
      const z = b.baseZ + Math.cos(t * 0.35 + b.phase) * 1.8;
      b.root.position.set(x, y, z);
      b.root.rotation.y = Math.sin(t * 0.35 + b.phase) * 0.14;
      b.root.rotation.z = Math.cos(t * 0.8 + b.phase) * 0.16;
    }
  }

  return { group, update };
}
