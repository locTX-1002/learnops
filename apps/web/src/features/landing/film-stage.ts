// Scene builders for the 4-shot LearnOps cinematic landing film.
// Pure Three.js helpers — zero React dependencies.
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { buildTrain } from "@/features/journey/journey-train";
import { puffTexture } from "@/features/journey/puff-texture";
import { createContactShadowTexture } from "@/features/journey/stage-env";
import type { FilmTextureBundle } from "./film-textures";

export const STRAND_COUNT = 4;
export const STRAND_SEGMENTS = 144;
export const STRAND_RING = 10;
export const RAIL_START_Z = 42;
export const RAIL_END_Z = -185;
export const RAIL_HALF_GAUGE = 0.92;
export const TRACK_Y = 0;

const STRAND_COLORS = ["#e0a500", "#c43854", "#3468cc", "#179682"] as const;
const RAIL_X_TARGETS = [-2.25, -RAIL_HALF_GAUGE, RAIL_HALF_GAUGE, 2.25] as const;

const RING_COS = Float32Array.from({ length: STRAND_RING + 1 }, (_, j) =>
  Math.cos((j / STRAND_RING) * Math.PI * 2),
);
const RING_SIN = Float32Array.from({ length: STRAND_RING + 1 }, (_, j) =>
  Math.sin((j / STRAND_RING) * Math.PI * 2),
);

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(t: number) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Full-dome dark-to-dawn sky gradient with subtle horizon sun glow. */
export interface SkyBackdrop {
  mesh: Mesh;
  uniforms: {
    uZenith: { value: Color };
    uMid: { value: Color };
    uHorizon: { value: Color };
    uSunColor: { value: Color };
    uSunStrength: { value: number };
    uSunDir: { value: Vector3 };
    uFogMatch: { value: Color };
  };
}

export function createSkyBackdrop(): SkyBackdrop {
  const uniforms = {
    uZenith: { value: new Color("#080a0c") },
    uMid: { value: new Color("#0d0f11") },
    uHorizon: { value: new Color("#17181b") },
    uSunColor: { value: new Color("#f5b800") },
    uSunStrength: { value: 0.0 },
    uSunDir: { value: new Vector3(0.0, 0.14, -1.0).normalize() },
    uFogMatch: { value: new Color("#0d0f11") },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: 1, // BackSide
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      uniform vec3 uSunDir;
      uniform vec3 uFogMatch;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        float horizonBand = exp(-abs(d.y - 0.06) * 6.5);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.48, 0.72, h));
        col = mix(col, uZenith, smoothstep(0.68, 0.96, h));
        col = mix(col, uHorizon, horizonBand * 0.5);
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float wideGlow = pow(sunDot, 4.5) * 0.48;
        float coreGlow = pow(sunDot, 48.0) * 0.9;
        col += uSunColor * (wideGlow + coreGlow) * uSunStrength;
        // Fade sky smoothly to transparent above horizon so scene.background shows with zero seam.
        float alpha = smoothstep(0.0, 0.34, d.y);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh(new SphereGeometry(320, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

/** Soft volumetric light cone with fresnel edge fade (no harsh polygon borders). */
export interface VolumetricBeam {
  mesh: Mesh;
  uniforms: {
    uColor: { value: Color };
    uOpacity: { value: number };
    uPower: { value: number };
  };
}

export function createVolumetricCone(
  radiusBottom: number,
  length: number,
  colorHex: string,
  power = 2.1,
): VolumetricBeam {
  const geo = new ConeGeometry(radiusBottom, length, 32, 1, true);
  // Shift so apex is at origin (0, 0, 0) and cone opens along +Y downward (-length).
  geo.translate(0, -length / 2, 0);
  const uniforms = {
    uColor: { value: new Color(colorHex) },
    uOpacity: { value: 0.25 },
    uPower: { value: power },
  };
  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uPower;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float rim = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edge = pow(rim, uPower);
        float along = smoothstep(0.0, 0.42, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float alpha = edge * along * uOpacity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return { mesh, uniforms };
}

/** 4 interlocking error strands that morph smoothly into endless parallel railway tracks. */
export interface KnotStrand {
  mesh: Mesh;
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  knotPos: Float32Array;
  railPos: Float32Array;
  center: Float32Array;
}

export interface StrandRig {
  group: Group;
  strands: KnotStrand[];
  coreLight: PointLight;
  update: (morph: number, time: number, still: boolean, glowBoost: number) => void;
}

export function createKnotStrands(): StrandRig {
  const group = new Group();
  const count = STRAND_SEGMENTS + 1;
  const vertices = count * (STRAND_RING + 1);
  const index: number[] = [];
  for (let i = 0; i < STRAND_SEGMENTS; i++) {
    for (let j = 0; j < STRAND_RING; j++) {
      const a = i * (STRAND_RING + 1) + j;
      const b = a + STRAND_RING + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }

  const strands: KnotStrand[] = STRAND_COLORS.map((hex, s) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices * 3), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(vertices * 3), 3));
    geometry.setIndex(index);

    const knotPos = new Float32Array(count * 3);
    const railPos = new Float32Array(count * 3);
    const phase = s * 1.57 + 0.35;
    const freqA = s % 2 === 0 ? 2 : 3;
    const freqB = s % 2 === 0 ? 3 : 2;
    const railX = RAIL_X_TARGETS[s]!;
    const railY = s === 1 || s === 2 ? TRACK_Y + 0.09 : TRACK_Y - 0.02;

    for (let i = 0; i < count; i++) {
      const u = i / STRAND_SEGMENTS;
      const g = u * Math.PI * 2;
      const taper = Math.sin(u * Math.PI);
      const r = 1.56 + s * 0.24 + 0.42 * Math.cos(freqB * g + phase);
      const kx = r * Math.cos(freqA * g + phase * 0.72) * (0.86 + 0.14 * taper);
      const ky = 1.48 + r * Math.sin(freqA * g + phase * 0.72) * 0.68 + Math.sin(freqB * g + s) * 0.34;
      const kz = Math.sin(freqB * g + phase * 1.35) * 0.42 + (s - 1.5) * 1.15;
      knotPos[i * 3] = kx;
      knotPos[i * 3 + 1] = ky;
      knotPos[i * 3 + 2] = kz;

      // Parallel rails run smoothly from behind camera into the horizon.
      railPos[i * 3] = railX;
      railPos[i * 3 + 1] = railY;
      railPos[i * 3 + 2] = lerp(RAIL_START_Z, RAIL_END_Z, u);
    }

    const color = new Color(hex);
    const material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: s === 0 ? 0.28 : 0.18,
      roughness: 0.24,
      metalness: 0.72,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    return {
      mesh,
      geometry,
      material,
      knotPos,
      railPos,
      center: new Float32Array(count * 3),
    };
  });

  const coreLight = new PointLight("#f5b800", 14, 18, 1.8);
  coreLight.position.set(0, 1.55, 0.8);
  group.add(coreLight);

  function update(morph: number, time: number, still: boolean, glowBoost: number) {
    const tMorph = clamp01(morph);
    const knotLife = 1 - smoothstep(clamp01(tMorph * 1.25));
    const breathe = still ? 0 : Math.sin(time * 1.35) * 0.04;
    const rotY = still ? 0 : time * 0.14 * knotLife;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    coreLight.intensity = lerp(16, 0, smoothstep(tMorph * 1.35)) * (1 + (still ? 0 : Math.sin(time * 2.2) * 0.12));

    strands.forEach((strand, s) => {
      const baseRadius = lerp(0.11, s === 1 || s === 2 ? 0.052 : 0.036, smoothstep(tMorph));
      const em = (s === 0 ? 0.3 : 0.19) * glowBoost + (s === 1 || s === 2 ? smoothstep(tMorph) * 0.24 : 0);
      strand.material.emissiveIntensity = em;

      const c = strand.center;
      const knot = strand.knotPos;
      const rail = strand.railPos;
      for (let i = 0; i < count; i++) {
        const u = i / STRAND_SEGMENTS;
        const j = i * 3;
        const waveDelay = s * 0.065 + (s % 2 === 0 ? u : 1 - u) * 0.28;
        const local = smoothstep((tMorph * 1.36 - waveDelay) / 0.72);
        const arc = Math.sin(local * Math.PI);

        // Rotate knot gently around Y before morphing out.
        const rx = knot[j]!;
        const ry = knot[j + 1]! - 1.45;
        const rz = knot[j + 2]!;
        const jitter = still
          ? 0
          : (Math.sin(time * 7.5 + u * 26 + s * 2.3) * 0.028 + Math.cos(time * 4.2 + u * 11 + s) * 0.018) *
            knotLife;
        const kx = rx * cosR + rz * sinR + jitter;
        const ky = 1.45 + ry * (1 + breathe) + jitter * 0.8;
        const kz = -rx * sinR + rz * cosR;

        // Dramatic outward spiral bloom during mid-pullback untangle.
        const burst = arc * (1.25 + s * 0.32);
        const bx = (s % 2 === 0 ? -1 : 1) * burst * Math.cos(u * Math.PI * 2 + s);
        const by = arc * (1.1 + Math.sin(u * Math.PI * 2 + s) * 0.55);

        c[j] = lerp(kx, rail[j]!, local) + bx;
        c[j + 1] = lerp(ky, rail[j + 1]!, local) + by;
        c[j + 2] = lerp(kz, rail[j + 2]!, local);
      }

      const posAttr = strand.geometry.getAttribute("position") as BufferAttribute;
      const nrmAttr = strand.geometry.getAttribute("normal") as BufferAttribute;
      const pos = posAttr.array as Float32Array;
      const nrm = nrmAttr.array as Float32Array;
      // Parallel Transport (Bishop) frame: zero sudden flips, zero pinched kinks on any 3D curve.
      let tPrevX = 0;
      let tPrevY = 0;
      let tPrevZ = -1;
      let nx = 1;
      let ny = 0;
      let nz = 0;
      let out = 0;

      for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - 1) * 3;
        const b = Math.min(STRAND_SEGMENTS, i + 1) * 3;
        const k = i * 3;
        let tx = c[b]! - c[a]!;
        let ty = c[b + 1]! - c[a + 1]!;
        let tz = c[b + 2]! - c[a + 2]!;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;

        if (i === 0) {
          // Initialize normal perpendicular to starting tangent.
          const rx = Math.abs(ty) < 0.85 ? 0 : 1;
          const ry = Math.abs(ty) < 0.85 ? 1 : 0;
          const rz = 0;
          const d = tx * rx + ty * ry + tz * rz;
          nx = rx - d * tx;
          ny = ry - d * ty;
          nz = rz - d * tz;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
        } else {
          // Rotate previous normal by minimal rotation from tPrev -> t.
          const cx = tPrevY * tz - tPrevZ * ty;
          const cy = tPrevZ * tx - tPrevX * tz;
          const cz = tPrevX * ty - tPrevY * tx;
          const sinA = Math.hypot(cx, cy, cz);
          const cosA = tPrevX * tx + tPrevY * ty + tPrevZ * tz;
          if (sinA > 1e-5) {
            const ax = cx / sinA;
            const ay = cy / sinA;
            const az = cz / sinA;
            const dotAN = ax * nx + ay * ny + az * nz;
            const kx = ay * nz - az * ny;
            const ky = az * nx - ax * nz;
            const kz = ax * ny - ay * nx;
            const oneMinus = 1 - cosA;
            const rnx = nx * cosA + kx * sinA + ax * dotAN * oneMinus;
            const rny = ny * cosA + ky * sinA + ay * dotAN * oneMinus;
            const rnz = nz * cosA + kz * sinA + az * dotAN * oneMinus;
            // Re-orthogonalize against current tangent to prevent drift.
            const dTN = rnx * tx + rny * ty + rnz * tz;
            nx = rnx - dTN * tx;
            ny = rny - dTN * ty;
            nz = rnz - dTN * tz;
            const nLen = Math.hypot(nx, ny, nz) || 1;
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
          }
        }
        tPrevX = tx;
        tPrevY = ty;
        tPrevZ = tz;

        const bx = ty * nz - tz * ny;
        const by = tz * nx - tx * nz;
        const bz = tx * ny - ty * nx;

        const u = i / STRAND_SEGMENTS;
        const taperEnd = tMorph > 0.4 ? 1 : 0.8 + 0.2 * Math.sin(u * Math.PI);
        const radius = baseRadius * taperEnd;

        for (let j = 0; j <= STRAND_RING; j++) {
          const cs = RING_COS[j]!;
          const sn = RING_SIN[j]!;
          const dx = bx * cs + nx * sn;
          const dy = by * cs + ny * sn;
          const dz = bz * cs + nz * sn;
          pos[out] = c[k]! + dx * radius;
          pos[out + 1] = c[k + 1]! + dy * radius;
          pos[out + 2] = c[k + 2]! + dz * radius;
          nrm[out] = dx;
          nrm[out + 1] = dy;
          nrm[out + 2] = dz;
          out += 3;
        }
      }
      posAttr.needsUpdate = true;
      nrmAttr.needsUpdate = true;
    });
  }

  update(0, 0, true, 1);
  return { group, strands, coreLight, update };
}

/** Six floating 3D Knowledge Cards that drift across Shot 1 and align into viaduct signposts in Shot 2. */
export interface KnowledgeCardActor {
  group: Group;
  update: (time: number, still: boolean, alignFactor: number, fadeOut: number) => void;
}

export function createKnowledgeCards(textures: FilmTextureBundle): KnowledgeCardActor {
  const group = new Group();
  const cardGeo = new PlaneGeometry(3.4, 1.98);
  const frameGeo = new BoxGeometry(3.52, 2.1, 0.06);
  const frameMat = new MeshStandardMaterial({
    color: "#22262e",
    emissive: "#f5b800",
    emissiveIntensity: 0.25,
    metalness: 0.75,
    roughness: 0.3,
    transparent: true,
    opacity: 0.9,
  });

  const openPositions: readonly [number, number, number, number][] = [
    [-12.2, 10.6, -7, 0.28],
    [12.4, 10.8, -9, -0.28],
    [-14.6, 6.2, -16, 0.22],
    [14.4, 6.6, -18, -0.22],
    [-15.2, 1.6, -26, 0.16],
    [16.2, 1.6, -28, -0.16],
  ];
  const alignedPositions: readonly [number, number, number, number][] = [
    [-8.2, 3.6, -12, 0.34],
    [8.2, 3.6, -12, -0.34],
    [-8.6, 3.6, -26, 0.28],
    [8.6, 3.6, -26, -0.28],
    [-8.8, 3.6, -40, 0.24],
    [8.8, 3.6, -40, -0.24],
  ];

  const cards = textures.knowledgeCards.map((tex, idx) => {
    const root = new Group();
    const mat = new MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.92,
      side: DoubleSide,
    });
    const face = new Mesh(cardGeo, mat);
    face.position.z = 0.04;
    const frame = new Mesh(frameGeo, frameMat);
    root.add(frame, face);
    root.renderOrder = 1;
    group.add(root);
    return {
      root,
      mat,
      open: openPositions[idx]!,
      aligned: alignedPositions[idx]!,
      phase: idx * 1.13,
    };
  });

  function update(time: number, still: boolean, alignFactor: number, fadeOut: number) {
    const align = smoothstep(alignFactor);
    const vis = clamp01(1 - fadeOut);
    frameMat.opacity = vis * 0.85;
    group.visible = vis > 0.02;
    if (!group.visible) return;
    const t = still ? 0 : time;
    for (const card of cards) {
      const bob = Math.sin(t * 0.85 + card.phase) * 0.35 * (1 - align * 0.65);
      card.root.position.set(
        lerp(card.open[0], card.aligned[0], align),
        lerp(card.open[1], card.aligned[1], align) + bob,
        lerp(card.open[2], card.aligned[2], align),
      );
      card.root.rotation.y =
        lerp(card.open[3], card.aligned[3], align) + (still ? 0 : Math.sin(t * 0.55 + card.phase) * 0.05);
      card.root.rotation.x = still ? 0 : Math.cos(t * 0.48 + card.phase) * 0.03 * (1 - align);
      card.mat.opacity = vis * lerp(0.88, 0.96, align);
    }
  }

  return { group, update };
}

/** Endless steel rails, wooden sleepers, ballast bed, Knowledge Gates, and dynamic signal masts. */
export interface RailwayCorridor {
  group: Group;
  setVisibility: (alpha: number, dawnFactor: number) => void;
  updatePulses: (time: number, still: boolean) => void;
  updateSignals: (trainZ: number, time: number, still: boolean) => void;
}

interface DynamicSignal {
  z: number;
  mat: MeshBasicMaterial;
  baseColor: Color;
  passedColor: Color;
}

export function createRailwayCorridor(textures: FilmTextureBundle): RailwayCorridor {
  const group = new Group();
  const length = RAIL_START_Z - RAIL_END_Z;
  const centerZ = (RAIL_START_Z + RAIL_END_Z) / 2;

  // Vast matte dark mist catcher beneath the cloud sea with soft radial alpha falloff (zero horizon seam).
  const groundFadeCanvas = document.createElement("canvas");
  groundFadeCanvas.width = 256;
  groundFadeCanvas.height = 256;
  const gctx = groundFadeCanvas.getContext("2d");
  if (gctx) {
    const grad = gctx.createRadialGradient(128, 128, 18, 128, 128, 124);
    grad.addColorStop(0.0, "rgba(255,255,255,1)");
    grad.addColorStop(0.32, "rgba(255,255,255,0.85)");
    grad.addColorStop(0.68, "rgba(255,255,255,0.18)");
    grad.addColorStop(1.0, "rgba(255,255,255,0)");
    gctx.fillStyle = "#000000";
    gctx.fillRect(0, 0, 256, 256);
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 256, 256);
  }
  const groundAlphaMap = new CanvasTexture(groundFadeCanvas);
  const groundMat = new MeshStandardMaterial({
    color: "#2a2024",
    roughness: 1.0,
    metalness: 0.0,
    alphaMap: groundAlphaMap,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const ground = new Mesh(new PlaneGeometry(360, 360), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -4.6, -28);
  group.add(ground);

  // Elevated 3D concrete viaduct bridge deck soaring above the cloud canyon (PBR concrete).
  const deckMat = new MeshStandardMaterial({
    map: textures.concrete.map,
    bumpMap: textures.concrete.bumpMap,
    bumpScale: 0.05,
    roughnessMap: textures.concrete.roughnessMap,
    roughness: 0.92,
    metalness: 0.08,
    transparent: true,
    opacity: 0,
  });
  const ballast = new Mesh(new BoxGeometry(5.8, 0.34, length), deckMat);
  ballast.position.set(0, -0.28, centerZ);
  ballast.receiveShadow = true;
  group.add(ballast);

  // Crushed gravel ballast bed directly beneath the sleepers.
  const gravelMat = new MeshStandardMaterial({
    map: textures.ballast.map,
    bumpMap: textures.ballast.bumpMap,
    bumpScale: 0.08,
    roughnessMap: textures.ballast.roughnessMap,
    roughness: 0.98,
    metalness: 0.04,
    transparent: true,
    opacity: 0,
  });
  const gravel = new Mesh(new BoxGeometry(3.5, 0.08, length), gravelMat);
  gravel.position.set(0, -0.1, centerZ);
  gravel.receiveShadow = true;
  group.add(gravel);

  // Rhythmic receding viaduct concrete support piers plunging down into the rolling clouds.
  const pierSpacing = 14;
  const pierCount = Math.floor(length / pierSpacing);
  const pierMat = new MeshStandardMaterial({
    map: textures.concrete.map,
    bumpMap: textures.concrete.bumpMap,
    bumpScale: 0.06,
    roughnessMap: textures.concrete.roughnessMap,
    roughness: 0.88,
    metalness: 0.1,
    transparent: true,
    opacity: 0,
  });
  const piers = new InstancedMesh(new BoxGeometry(2.8, 9.2, 1.15), pierMat, pierCount);
  const pierDummy = new Object3D();
  for (let i = 0; i < pierCount; i++) {
    pierDummy.position.set(0, -4.95, RAIL_START_Z - 4 - i * pierSpacing);
    pierDummy.updateMatrix();
    piers.setMatrixAt(i, pierDummy.matrix);
  }
  piers.instanceMatrix.needsUpdate = true;
  piers.castShadow = true;
  piers.receiveShadow = true;
  group.add(piers);

  // Sleek viaduct steel side safety railings.
  const railingMat = new MeshStandardMaterial({
    map: textures.brushedSteel.map,
    roughnessMap: textures.brushedSteel.roughnessMap,
    color: "#808b99",
    roughness: 0.36,
    metalness: 0.85,
    transparent: true,
    opacity: 0,
  });
  const railPostGeo = new BoxGeometry(0.08, 0.85, 0.08);
  const railPostCount = Math.floor(length / 5) * 2;
  const railPosts = new InstancedMesh(railPostGeo, railingMat, railPostCount);
  let rpi = 0;
  for (let z = RAIL_START_Z; z > RAIL_END_Z && rpi + 1 < railPostCount; z -= 5) {
    for (const side of [-1, 1]) {
      pierDummy.position.set(side * 2.75, 0.32, z);
      pierDummy.updateMatrix();
      railPosts.setMatrixAt(rpi++, pierDummy.matrix);
    }
  }
  railPosts.instanceMatrix.needsUpdate = true;
  group.add(railPosts);
  for (const side of [-1, 1]) {
    const topBar = new Mesh(new BoxGeometry(0.07, 0.07, length), railingMat);
    topBar.position.set(side * 2.75, 0.72, centerZ);
    const midBar = new Mesh(new BoxGeometry(0.04, 0.04, length), railingMat);
    midBar.position.set(side * 2.75, 0.36, centerZ);
    group.add(topBar, midBar);
  }

  // 4 signature luminous chromatic guide rails running straight into the sunrise.
  const chromaticMats = STRAND_COLORS.map(
    (hex) =>
      new MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0,
      }),
  );
  STRAND_COLORS.forEach((_, idx) => {
    const x = RAIL_X_TARGETS[idx]!;
    const isInner = idx === 1 || idx === 2;
    const guide = new Mesh(new BoxGeometry(isInner ? 0.08 : 0.065, 0.07, length), chromaticMats[idx]);
    guide.position.set(x, isInner ? 0.05 : -0.04, centerZ);
    group.add(guide);
  });

  // Animated traveling golden/chromatic light-pulse beads racing down the 4 rails toward the dawn.
  const pulseGeo = new BoxGeometry(0.14, 0.11, 4.2);
  const pulseMats = STRAND_COLORS.map(
    (hex) =>
      new MeshBasicMaterial({
        color: new Color(hex).lerp(new Color("#ffffff"), 0.45),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
  );
  const pulses: { mesh: Mesh; lane: number; offset: number; speed: number }[] = [];
  for (let lane = 0; lane < 4; lane++) {
    for (let k = 0; k < 3; k++) {
      const m = new Mesh(pulseGeo, pulseMats[lane]);
      m.position.set(RAIL_X_TARGETS[lane]!, lane === 1 || lane === 2 ? 0.08 : 0.01, -k * 65);
      group.add(m);
      pulses.push({ mesh: m, lane, offset: k / 3 + lane * 0.11, speed: 0.16 + lane * 0.015 });
    }
  }

  // Twin brushed steel rail heads directly underneath the train wheels.
  const railMat = new MeshStandardMaterial({
    map: textures.brushedSteel.map,
    roughnessMap: textures.brushedSteel.roughnessMap,
    color: "#dce5ee",
    roughness: 0.2,
    metalness: 0.92,
    transparent: true,
    opacity: 0,
  });
  for (const x of [-RAIL_HALF_GAUGE, RAIL_HALF_GAUGE]) {
    const rail = new Mesh(new BoxGeometry(0.12, 0.16, length), railMat);
    rail.position.set(x, -0.01, centerZ);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);
  }

  // Instanced grained oak wooden sleepers running the full corridor.
  const sleeperSpacing = 1.15;
  const sleeperCount = Math.floor(length / sleeperSpacing);
  const sleeperMat = new MeshStandardMaterial({
    map: textures.oakSleeper.map,
    bumpMap: textures.oakSleeper.bumpMap,
    bumpScale: 0.05,
    roughness: 0.84,
    metalness: 0.08,
    transparent: true,
    opacity: 0,
  });
  const sleepers = new InstancedMesh(new BoxGeometry(2.9, 0.1, 0.28), sleeperMat, sleeperCount);
  const dummy = new Object3D();
  for (let i = 0; i < sleeperCount; i++) {
    dummy.position.set(0, -0.08, RAIL_START_Z - i * sleeperSpacing);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  sleepers.castShadow = true;
  sleepers.receiveShadow = true;
  group.add(sleepers);

  // Trackside dynamic signal masts that switch amber -> emerald green as the train sweeps past!
  const mastMat = new MeshStandardMaterial({
    color: "#22262b",
    roughness: 0.45,
    metalness: 0.72,
    transparent: true,
    opacity: 0,
  });
  const mastGeo = new CylinderGeometry(0.06, 0.09, 4.6, 8);
  const armGeo = new BoxGeometry(0.95, 0.09, 0.09);
  const headGeo = new BoxGeometry(0.32, 0.68, 0.22);
  const lampGeo = new SphereGeometry(0.11, 10, 8);
  const dynamicSignals: DynamicSignal[] = [];
  const amberHex = new Color("#ffd155");
  const emeraldHex = new Color("#34e89e");

  const mastPositions: number[] = [];
  // Skip corridor zone near the Shot 3 low-angle camera so no pole blocks the hero lens.
  for (let z = -14; z >= -160; z -= 16) mastPositions.push(z);
  mastPositions.forEach((z, idx) => {
    const side = idx % 2 === 0 ? -1 : 1;
    const x = side * 3.8;
    const mast = new Mesh(mastGeo, mastMat);
    mast.position.set(x, 2.0, z);
    mast.castShadow = true;
    const arm = new Mesh(armGeo, mastMat);
    arm.position.set(x - side * 0.44, 4.15, z);
    const head = new Mesh(headGeo, mastMat);
    head.position.set(x - side * 0.85, 4.05, z);
    const lampMat = new MeshBasicMaterial({
      color: amberHex.clone(),
      transparent: true,
      opacity: 0,
    });
    const lamp = new Mesh(lampGeo, lampMat);
    lamp.position.set(x - side * 0.85, 4.12, z + 0.14);
    group.add(mast, arm, head, lamp);
    dynamicSignals.push({ z, mat: lampMat, baseColor: amberHex, passedColor: emeraldHex });
  });

  // 4 Arched LearnOps Knowledge Signal Gates spanning the viaduct.
  const gateZs = [-16, -44, -76, -108] as const;
  const gateMatList: MeshBasicMaterial[] = [];
  const gateSignGeo = new PlaneGeometry(4.8, 1.2);
  gateZs.forEach((z, i) => {
    const signTex = textures.gateSigns[i];
    if (!signTex) return;
    const archGroup = new Group();
    for (const side of [-1, 1]) {
      const col = new Mesh(new BoxGeometry(0.28, 6.2, 0.34), mastMat);
      col.position.set(side * 3.35, 3.0, z);
      col.castShadow = true;
      archGroup.add(col);
    }
    const beam = new Mesh(new BoxGeometry(7.0, 0.36, 0.42), mastMat);
    beam.position.set(0, 6.0, z);
    archGroup.add(beam);

    const signMat = new MeshBasicMaterial({
      map: signTex,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
    });
    gateMatList.push(signMat);
    const signBoard = new Mesh(gateSignGeo, signMat);
    signBoard.position.set(0, 6.65, z + 0.24);
    archGroup.add(signBoard);

    for (const side of [-2.4, 2.4]) {
      const gLampMat = new MeshBasicMaterial({
        color: amberHex.clone(),
        transparent: true,
        opacity: 0,
      });
      const gLamp = new Mesh(lampGeo, gLampMat);
      gLamp.position.set(side, 6.0, z + 0.28);
      archGroup.add(gLamp);
      dynamicSignals.push({ z, mat: gLampMat, baseColor: amberHex, passedColor: emeraldHex });
    }
    group.add(archGroup);
  });

  let corridorAlpha = 0;

  function setVisibility(alpha: number, dawnFactor: number) {
    const a = clamp01(alpha);
    corridorAlpha = a;
    groundMat.opacity = a * 0.52;
    deckMat.opacity = a;
    gravelMat.opacity = a;
    pierMat.opacity = a;
    railingMat.opacity = a;
    railMat.opacity = a;
    sleeperMat.opacity = a;
    mastMat.opacity = a;
    for (const sig of dynamicSignals) sig.mat.opacity = a;
    for (const gm of gateMatList) gm.opacity = a * 0.94;
    chromaticMats.forEach((m) => {
      m.opacity = a * lerp(0.95, 0.72, dawnFactor);
    });
    pulseMats.forEach((m) => {
      m.opacity = a * lerp(0.85, 0.55, dawnFactor);
    });
    groundMat.color.set("#36262a").lerp(new Color("#5e4228"), dawnFactor * 0.7);
    group.visible = a > 0.01;
  }

  function updatePulses(time: number, still: boolean) {
    if (!group.visible) return;
    const t = still ? 0.2 : time;
    for (let i = 0; i < pulses.length; i++) {
      const p = pulses[i]!;
      const u = (p.offset + t * p.speed) % 1;
      p.mesh.position.z = lerp(RAIL_START_Z, RAIL_END_Z, u);
    }
  }

  function updateSignals(trainZ: number, time: number, still: boolean) {
    if (!group.visible) return;
    const pulse = still ? 1 : 0.85 + Math.sin(time * 5.2) * 0.15;
    for (const sig of dynamicSignals) {
      const passed = trainZ > sig.z - 2;
      sig.mat.color.copy(passed ? sig.passedColor : sig.baseColor);
      sig.mat.opacity = corridorAlpha * (passed ? 1.0 : pulse * 0.88);
    }
  }

  setVisibility(0, 0);
  return { group, setVisibility, updatePulses, updateSignals };
}

/** Hero 3D locomotive & carriages adapted from LearnOps `journey-train.ts`. */
export interface CinemaTrain {
  group: Group;
  headlightBeam: VolumetricBeam;
  headLight: PointLight;
  flareSprite: Sprite;
  updateVfx: (dt: number, active: boolean, speedFactor: number, still: boolean) => void;
  setVisibleAlpha: (on: boolean) => void;
}

interface Puff {
  sprite: Sprite;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  tier: "core" | "outer";
}

interface Spark {
  sprite: Sprite;
  age: number;
  life: number;
  side: -1 | 1;
  vx: number;
  vy: number;
  vz: number;
}

export function createCinemaTrain(textures: FilmTextureBundle): CinemaTrain {
  const group = new Group();
  const scale = 0.56;
  const cars = buildTrain(
    {
      body: "#1b1f25",
      roof: "#0d1014",
      skirt: "#30363e",
      line: "#f5b800",
    },
    scale,
    256,
    false,
  );

  const windowGlowMat = new MeshBasicMaterial({ color: "#ffd15c" });
  const tailGlowMat = new MeshBasicMaterial({ color: "#ff5a76" });
  const windowStripGeo = new BoxGeometry(0.09, 0.48, 1.95);
  const badgeGeo = new PlaneGeometry(3.2, 1.2);
  const underGlowMat = new MeshBasicMaterial({
    color: "#f5b800",
    transparent: true,
    opacity: 0.28,
  });

  let cursorZ = 0;
  cars.forEach((car, idx) => {
    const carLen = car.length;
    const rawLen = carLen / scale;
    car.group.position.set(0, -0.02, cursorZ - carLen / 2);
    car.group.traverse((child) => {
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    // Glowing amber carriage window bays along both sides (unscaled car coordinates).
    const winStart = idx === 0 ? 4.2 : rawLen / 2 - 2.0;
    const winEnd = -rawLen / 2 + 2.0;
    const bayCount = idx === 0 ? 5 : 6;
    for (let b = 0; b < bayCount; b++) {
      const z = lerp(winStart, winEnd, b / (bayCount - 1));
      for (const side of [-1, 1]) {
        const win = new Mesh(windowStripGeo, windowGlowMat);
        win.position.set(side * 1.66, 2.34, z);
        car.group.add(win);
      }
    }

    // Illuminated LearnOps track badge mounted on both sides of every car!
    const badgeTex = textures.carBadges[idx % textures.carBadges.length];
    if (badgeTex) {
      const badgeMat = new MeshBasicMaterial({ map: badgeTex, transparent: true, opacity: 0.96 });
      for (const side of [-1, 1]) {
        const plaque = new Mesh(badgeGeo, badgeMat);
        plaque.position.set(side * 1.72, 1.38, idx === 0 ? -1.4 : 0);
        plaque.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
        car.group.add(plaque);
      }
    }

    // Subtle warm under-carriage rail light glow strip.
    if (idx < 3) {
      const strip = new Mesh(new BoxGeometry(2.6, 0.1, rawLen * 0.68), underGlowMat);
      strip.position.set(0, 0.34, idx === 0 ? -2.2 : 0);
      car.group.add(strip);
    }

    if (idx === cars.length - 1) {
      for (const sx of [-0.95, 0.95]) {
        const tail = new Mesh(new SphereGeometry(0.24, 10, 8), tailGlowMat);
        tail.position.set(sx, 1.55, -rawLen / 2);
        car.group.add(tail);
      }
    }

    group.add(car.group);
    cursorZ -= carLen + 0.35;
  });

  // Twin sleek recessed horizontal LED headlight bars + golden brow trim (replaces round dot lamp).
  const lampLensMat = new MeshBasicMaterial({ color: "#fff6d6" });
  const headlampGeo = new RoundedBoxGeometry(0.42, 0.11, 0.08, 3, 0.04);
  for (const sx of [-0.56, 0.56]) {
    const bar = new Mesh(headlampGeo, lampLensMat);
    bar.position.set(sx, 0.96, 0.04);
    group.add(bar);
  }
  const browMat = new MeshBasicMaterial({ color: "#f5b800", transparent: true, opacity: 0.9 });
  const brow = new Mesh(new BoxGeometry(1.16, 0.035, 0.05), browMat);
  brow.position.set(0, 1.12, -0.02);
  group.add(brow);

  // Folded roof steel pantograph on car 0 roof for realistic electric high-speed rail silhouette.
  const pantoMat = new MeshStandardMaterial({ color: "#7f8894", roughness: 0.34, metalness: 0.88 });
  const pantoBase = new Mesh(new RoundedBoxGeometry(0.95, 0.08, 1.25, 2, 0.03), pantoMat);
  pantoBase.position.set(0, 2.58, -4.2);
  const strutGeo = new BoxGeometry(0.055, 0.58, 0.055);
  for (const sx of [-0.28, 0.28]) {
    const strutA = new Mesh(strutGeo, pantoMat);
    strutA.position.set(sx, 2.84, -3.96);
    strutA.rotation.x = 0.68;
    const strutB = new Mesh(strutGeo, pantoMat);
    strutB.position.set(sx, 2.84, -4.44);
    strutB.rotation.x = -0.68;
    group.add(strutA, strutB);
  }
  const shoe = new Mesh(new RoundedBoxGeometry(1.18, 0.05, 0.14, 2, 0.02), pantoMat);
  shoe.position.set(0, 3.06, -4.2);
  group.add(pantoBase, shoe);

  // Soft elliptical contact AO shadow resting on the viaduct beneath the locomotive & lead cars.
  const aoTex = createContactShadowTexture();
  const aoMat = new MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.62, depthWrite: false });
  const aoPlane = new Mesh(new PlaneGeometry(3.8, 13.5), aoMat);
  aoPlane.rotation.x = -Math.PI / 2;
  aoPlane.position.set(0, 0.02, -5.2);
  group.add(aoPlane);

  // Anamorphic horizontal cinema lens flare streaking across the locomotive nose.
  const flareMat = new SpriteMaterial({
    map: textures.anamorphicFlare,
    transparent: true,
    opacity: 0.72,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const flareSprite = new Sprite(flareMat);
  flareSprite.position.set(0, 1.05, 0.25);
  flareSprite.scale.set(6.4, 1.4, 1);
  flareSprite.renderOrder = 5;
  group.add(flareSprite);

  // Real volumetric golden headlamp cone slicing forward through the mist along +Z!
  const headlightBeam = createVolumetricCone(6.2, 34, "#ffdb70", 1.75);
  headlightBeam.mesh.rotation.x = -Math.PI / 2;
  headlightBeam.mesh.position.set(0, 1.02, 0.05);
  headlightBeam.uniforms.uOpacity.value = 0.36;
  group.add(headlightBeam.mesh);

  // Warm point light right in front of the locomotive nose casting gold across the steel rails.
  const headLight = new PointLight("#ffd15c", 38, 38, 1.35);
  headLight.position.set(0, 1.5, 4.2);
  group.add(headLight);

  // 2-layer dynamic steam exhaust (tight bright inner core + wide curling outer plumes).
  const tex = puffTexture();
  const puffs: Puff[] = Array.from({ length: 24 }, (_, i) => {
    const tier: "core" | "outer" = i < 10 ? "core" : "outer";
    const mat = new SpriteMaterial({
      map: tex,
      color: tier === "core" ? "#fff4dc" : "#c7bec0",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    group.add(sprite);
    const life = tier === "core" ? 0.9 + (i % 4) * 0.14 : 2.1 + (i % 5) * 0.25;
    return {
      sprite,
      age: (i / 24) * life,
      life,
      vx: (Math.sin(i * 3.7) * 0.5) * (tier === "core" ? 0.2 : 0.65),
      vy: tier === "core" ? 1.15 : 0.72 + (i % 3) * 0.24,
      vz: tier === "core" ? -2.2 : -3.4 - (i % 4) * 0.55,
      tier,
    };
  });

  // 24 pooled golden wheel/rail spark sprites streaming behind the front bogies at speed.
  const sparks: Spark[] = Array.from({ length: 24 }, (_, i) => {
    const mat = new SpriteMaterial({
      map: textures.spark,
      color: i % 3 === 0 ? "#fff5c2" : "#ffba42",
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    sprite.renderOrder = 4;
    group.add(sprite);
    const life = 0.36 + (i % 5) * 0.08;
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    return {
      sprite,
      age: (i / 24) * life,
      life,
      side,
      vx: side * (0.45 + (i % 4) * 0.22),
      vy: 0.7 + (i % 3) * 0.35,
      vz: -5.5 - (i % 5) * 1.4,
    };
  });

  function updateVfx(dt: number, active: boolean, speedFactor: number, still: boolean) {
    const spd = clamp01(speedFactor);
    for (const p of puffs) {
      if (!active) {
        p.sprite.material.opacity = 0;
        continue;
      }
      if (!still) p.age += dt;
      if (p.age >= p.life) p.age -= p.life;
      const k = p.age / p.life;
      const swirl = Math.sin(k * 6.2 + p.life * 3) * (p.tier === "outer" ? 0.42 : 0.08);
      p.sprite.position.set(
        p.vx * p.age + swirl,
        2.1 + p.vy * p.age,
        -2.7 + p.vz * p.age * (0.7 + spd * 0.6),
      );
      const scale = p.tier === "core" ? 0.45 + k * 1.3 : 0.8 + k * 3.1;
      p.sprite.scale.set(scale, scale, 1);
      const maxOp = p.tier === "core" ? 0.28 : 0.17;
      p.sprite.material.opacity = still ? maxOp * 0.65 * (1 - k) : Math.sin(k * Math.PI) * maxOp;
    }

    for (const s of sparks) {
      if (!active || spd < 0.15) {
        s.sprite.material.opacity = 0;
        continue;
      }
      if (!still) s.age += dt;
      if (s.age >= s.life) s.age -= s.life;
      const k = s.age / s.life;
      s.sprite.position.set(
        s.side * 0.92 + s.vx * s.age,
        0.16 + Math.max(0, s.vy * s.age - 1.8 * s.age * s.age),
        -1.5 + s.vz * s.age,
      );
      const sc = 0.22 * (1 - k * 0.6);
      s.sprite.scale.set(sc * 1.6, sc, 1);
      s.sprite.material.opacity = still ? 0 : (1 - k) * spd * 0.9;
    }
  }

  function setVisibleAlpha(on: boolean) {
    group.visible = on;
  }

  return { group, headlightBeam, headLight, flareSprite, updateVfx, setVisibleAlpha };
}

/** Architectural Dawn Station Finale: cantilevered steel trusses, LED board, 90-day Heatmap Wall & volumetric cones. */
export interface DawnStation {
  group: Group;
  setGlow: (amount: number) => void;
}

export function createDawnStation(textures: FilmTextureBundle): DawnStation {
  const group = new Group();

  const deckMat = new MeshStandardMaterial({
    map: textures.concrete.map,
    bumpMap: textures.concrete.bumpMap,
    bumpScale: 0.04,
    roughnessMap: textures.concrete.roughnessMap,
    color: "#363332",
    roughness: 0.72,
    metalness: 0.14,
    transparent: true,
    opacity: 0,
  });
  const edgeMat = new MeshBasicMaterial({ color: "#f5b800", transparent: true, opacity: 0 });
  const roofMat = new MeshStandardMaterial({
    color: "#15171b",
    roughness: 0.36,
    metalness: 0.78,
    transparent: true,
    opacity: 0,
  });
  const steelMat = new MeshStandardMaterial({
    map: textures.brushedSteel.map,
    roughnessMap: textures.brushedSteel.roughnessMap,
    color: "#5c6470",
    roughness: 0.28,
    metalness: 0.9,
    transparent: true,
    opacity: 0,
  });
  const glassMat = new MeshStandardMaterial({
    color: "#a7cde0",
    transparent: true,
    opacity: 0,
    roughness: 0.08,
    metalness: 0.4,
    side: DoubleSide,
  });
  const lightBarMat = new MeshBasicMaterial({ color: "#ffd875", transparent: true, opacity: 0 });

  // Main beveled station platform on the left side (-X) running parallel to the parked train.
  const stationZ = -18;
  const platLength = 46;
  const platform = new Mesh(new RoundedBoxGeometry(7.2, 0.92, platLength, 3, 0.12), deckMat);
  platform.position.set(-5.6, 0.16, stationZ);
  platform.receiveShadow = true;
  group.add(platform);

  // Crisp glowing signal-gold safety edge stripe along the train-facing platform curb.
  const safetyStripe = new Mesh(new RoundedBoxGeometry(0.16, 0.07, platLength - 0.8, 2, 0.03), edgeMat);
  safetyStripe.position.set(-2.12, 0.64, stationZ);
  group.add(safetyStripe);

  // Beveled cantilevered architectural steel canopy sheltering the platform.
  const canopy = new Mesh(new RoundedBoxGeometry(7.8, 0.24, platLength - 6, 3, 0.08), roofMat);
  canopy.position.set(-5.4, 5.2, stationZ);
  canopy.rotation.z = 0.05;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  group.add(canopy);

  // Dark brushed steel fascia trim framing the canopy rim.
  const fascia = new Mesh(new RoundedBoxGeometry(0.14, 0.28, platLength - 6, 2, 0.04), steelMat);
  fascia.position.set(-1.52, 5.38, stationZ);
  group.add(fascia);

  // Glowing golden strip lights tucked beneath the canopy lips.
  const underLight = new Mesh(new BoxGeometry(0.24, 0.1, platLength - 7), lightBarMat);
  underLight.position.set(-2.35, 4.98, stationZ);
  const rearUnderLight = new Mesh(new BoxGeometry(0.24, 0.1, platLength - 7), lightBarMat);
  rearUnderLight.position.set(-7.9, 4.78, stationZ);
  group.add(underLight, rearUnderLight);

  // Tempered glass safety balustrade along the outer rear platform edge.
  const glassWall = new Mesh(new PlaneGeometry(platLength - 4, 1.35), glassMat);
  glassWall.position.set(-9.0, 1.28, stationZ);
  glassWall.rotation.y = Math.PI / 2;
  const topRail = new Mesh(new RoundedBoxGeometry(0.1, 0.08, platLength - 4, 2, 0.03), steelMat);
  topRail.position.set(-9.0, 1.98, stationZ);
  group.add(glassWall, topRail);

  // Six curved architectural steel station arches anchored cleanly from rear deck columns up into the canopy.
  const ribGeo = new TorusGeometry(3.2, 0.12, 10, 24, Math.PI * 0.56);
  const rearColGeo = new RoundedBoxGeometry(0.26, 4.55, 0.26, 2, 0.05);
  const benchGeo = new RoundedBoxGeometry(0.82, 0.42, 2.4, 3, 0.08);
  const slotLightGeo = new BoxGeometry(0.14, 0.05, 1.2);
  for (let i = 0; i < 6; i++) {
    const z = stationZ - 17 + i * 6.8;
    const col = new Mesh(rearColGeo, steelMat);
    col.position.set(-8.35, 2.75, z);
    col.castShadow = true;
    const rib = new Mesh(ribGeo, steelMat);
    rib.position.set(-5.35, 2.2, z);
    rib.rotation.z = Math.PI * 0.44;
    rib.castShadow = true;
    group.add(col, rib);

    if (i % 2 === 1) {
      const bench = new Mesh(benchGeo, roofMat);
      bench.position.set(-6.9, 0.84, z);
      bench.castShadow = true;
      bench.receiveShadow = true;
      group.add(bench);
    }

    const floorSlot = new Mesh(slotLightGeo, lightBarMat);
    floorSlot.position.set(-2.95, 0.64, z);
    group.add(floorSlot);
  }

  // Suspended beveled LED Departure Board ("LEARNOPS EXPRESS | 6 TRACKS · 127 LESSONS | FSRS-5 LIVE").
  const ledBoardMat = new MeshBasicMaterial({ map: textures.ledBoard, side: DoubleSide, transparent: true, opacity: 0 });
  const ledFrame = new Mesh(new RoundedBoxGeometry(7.3, 1.95, 0.24, 3, 0.08), roofMat);
  ledFrame.position.set(-5.3, 6.25, -4.5);
  const ledFace = new Mesh(new PlaneGeometry(6.9, 1.72), ledBoardMat);
  ledFace.position.set(-5.3, 6.25, -4.36);
  group.add(ledFrame, ledFace);

  // Glowing 90-Day Activity Heatmap wall mounted along the station interior back bay.
  const heatmapMat = new MeshBasicMaterial({ map: textures.heatmapWall, side: DoubleSide, transparent: true, opacity: 0 });
  const heatmapPanel = new Mesh(new PlaneGeometry(8.4, 3.15), heatmapMat);
  heatmapPanel.position.set(-8.86, 2.95, -18);
  heatmapPanel.rotation.y = Math.PI / 2;
  group.add(heatmapPanel);

  // Three soft volumetric overhead canopy light cones.
  const cones = [-8, -18, -28].map((cz) => {
    const cone = createVolumetricCone(2.9, 4.7, "#ffd97d", 2.2);
    cone.mesh.position.set(-4.2, 4.95, cz);
    cone.uniforms.uOpacity.value = 0;
    group.add(cone.mesh);
    return cone;
  });

  // Low-profile glowing golden rail-edge guide strip along +X so the sunrise horizon stays wide open.
  const rightGuide = new Mesh(new BoxGeometry(0.14, 0.05, 42), edgeMat);
  rightGuide.position.set(2.15, 0.04, stationZ - 2);
  group.add(rightGuide);

  // Warm overhead station flood lights casting rich amber glow over train & canopy.
  const warmPoolA = new PointLight("#f5b800", 48, 42, 1.3);
  warmPoolA.position.set(-3.2, 4.4, -10);
  const warmPoolB = new PointLight("#ffc957", 44, 42, 1.3);
  warmPoolB.position.set(-3.2, 4.4, -26);
  group.add(warmPoolA, warmPoolB);

  function setGlow(amount: number) {
    const a = smoothstep(clamp01(amount));
    group.position.y = lerp(-1.8, 0, a);
    warmPoolA.intensity = 52 * a;
    warmPoolB.intensity = 46 * a;
    deckMat.opacity = a;
    roofMat.opacity = a;
    steelMat.opacity = a;
    glassMat.opacity = 0.24 * a;
    ledBoardMat.opacity = a;
    heatmapMat.opacity = a;
    edgeMat.opacity = 0.92 * a;
    lightBarMat.opacity = 0.95 * a;
    for (const cone of cones) cone.uniforms.uOpacity.value = 0.14 * a;
    group.visible = amount > 0.005;
  }

  setGlow(0);
  return { group, setGlow };
}

/** Floating ambient dust motes drifting softly through the studio beam & dawn haze. */
export interface DustMotes {
  points: Points;
  update: (dt: number, still: boolean, dawnFactor: number) => void;
}

export function createDustMotes(): DustMotes {
  const count = 180;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 28;
    positions[i * 3 + 1] = -0.5 + Math.random() * 14;
    positions[i * 3 + 2] = -36 + Math.random() * 54;
    speeds[i] = 0.14 + Math.random() * 0.34;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));

  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  g.addColorStop(0, "rgba(255,235,180,0.95)");
  g.addColorStop(0.5, "rgba(255,215,120,0.35)");
  g.addColorStop(1, "rgba(255,215,120,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;

  const mat = new PointsMaterial({
    size: 0.14,
    map: texture,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: AdditiveBlending,
    color: "#ffe296",
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;

  function update(dt: number, still: boolean, dawnFactor: number) {
    mat.opacity = lerp(0.52, 0.38, dawnFactor);
    if (still) return;
    const attr = geo.getAttribute("position") as BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1]! += speeds[i]! * dt * 0.42;
      arr[i * 3]! += Math.sin(arr[i * 3 + 2]! * 0.25 + i) * dt * 0.08;
      if (arr[i * 3 + 1]! > 13.5) arr[i * 3 + 1] = -0.4;
    }
    attr.needsUpdate = true;
  }

  return { points, update };
}

/** Ensures every mesh/geometry/material/texture in the Three.js scene is freed cleanly on unmount. */
export function disposeSceneTree(root: Object3D) {
  const seenGeos = new Set<BufferGeometry>();
  const seenMats = new Set<object>();
  const seenTex = new Set<CanvasTexture>();

  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const rawMat = mesh.material;
    if (!rawMat) return;
    const list = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const m of list) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);
      const anyMat = m as unknown as Record<string, unknown>;
      for (const key of ["map", "bumpMap", "emissiveMap", "alphaMap", "roughnessMap", "metalnessMap", "normalMap"]) {
        const tex = anyMat[key];
        if (tex instanceof CanvasTexture && !seenTex.has(tex)) {
          seenTex.add(tex);
          tex.dispose();
        }
      }
      m.dispose();
    }
  });
}


