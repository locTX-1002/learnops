// Procedural offline PBR textures for the 3D Train Depot diorama (/profile).
// Deterministic PRNG, zero external image assets, strict CSP safe.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";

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

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext("2d")!];
}

function finishTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  options: { srgb?: boolean; repeat?: [number, number] } = {},
): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  if (options.srgb) tex.colorSpace = SRGBColorSpace;
  if (options.repeat) {
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(options.repeat[0], options.repeat[1]);
  }
  tex.anisotropy = Math.max(1, anisotropy);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface DepotTextureBundle {
  concrete: { map: CanvasTexture; bumpMap: CanvasTexture; roughnessMap: CanvasTexture };
  ballast: { map: CanvasTexture; bumpMap: CanvasTexture; roughnessMap: CanvasTexture };
  oakSleeper: { map: CanvasTexture; bumpMap: CanvasTexture };
  brushedSteel: { map: CanvasTexture; roughnessMap: CanvasTexture };
  bayPlaques: CanvasTexture[];
  lampHalo: CanvasTexture;
}

function createConcrete(anisotropy: number) {
  const rng = mulberry32(3109);
  const size = 512;
  const [cM, m] = makeCanvas(size, size);
  const [cB, b] = makeCanvas(size, size);
  const [cR, r] = makeCanvas(size, size);

  m.fillStyle = "#c9d0cb";
  m.fillRect(0, 0, size, size);
  b.fillStyle = "#808080";
  b.fillRect(0, 0, size, size);
  r.fillStyle = "#cfcfcf";
  r.fillRect(0, 0, size, size);

  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 16 + rng() * 44;
    const shade = 180 + Math.floor(rng() * 40);
    const g = m.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, `rgba(${shade},${shade + 3},${shade},0.16)`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    m.fillStyle = g;
    m.beginPath();
    m.arc(x, y, rad, 0, Math.PI * 2);
    m.fill();

    const rv = 175 + Math.floor(rng() * 65);
    r.fillStyle = `rgba(${rv},${rv},${rv},0.18)`;
    r.beginPath();
    r.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    r.fill();
  }

  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const sz = 1 + rng() * 2;
    const light = rng() > 0.5;
    m.fillStyle = light ? "rgba(255,255,255,0.16)" : "rgba(62,68,66,0.14)";
    m.fillRect(x, y, sz, sz);
    b.fillStyle = light ? "rgba(180,180,180,0.28)" : "rgba(80,80,80,0.28)";
    b.fillRect(x, y, sz, sz);
  }

  // Expansion slab seams.
  for (let y = 0; y < size; y += 128) {
    m.fillStyle = "rgba(70,76,74,0.34)";
    m.fillRect(0, y, size, 2);
    b.fillStyle = "#323232";
    b.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 128) {
    m.fillStyle = "rgba(70,76,74,0.28)";
    m.fillRect(x, 0, 2, size);
    b.fillStyle = "#383838";
    b.fillRect(x, 0, 2, size);
  }

  return {
    map: finishTexture(cM, anisotropy, { srgb: true, repeat: [2, 2] }),
    bumpMap: finishTexture(cB, anisotropy, { repeat: [2, 2] }),
    roughnessMap: finishTexture(cR, anisotropy, { repeat: [2, 2] }),
  };
}

function createBallast(anisotropy: number) {
  const rng = mulberry32(4211);
  const size = 256;
  const [cM, m] = makeCanvas(size, size);
  const [cB, b] = makeCanvas(size, size);
  const [cR, r] = makeCanvas(size, size);

  m.fillStyle = "#6c706b";
  m.fillRect(0, 0, size, size);
  b.fillStyle = "#505050";
  b.fillRect(0, 0, size, size);
  r.fillStyle = "#ededed";
  r.fillRect(0, 0, size, size);

  const tones = ["#7c807a", "#8e8c85", "#656862", "#9c978d", "#5c5e5a"];
  for (let i = 0; i < 1800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 2 + rng() * 3.8;
    const ry = 1.6 + rng() * 3.1;
    const rot = rng() * Math.PI;
    m.save();
    m.translate(x, y);
    m.rotate(rot);
    m.fillStyle = tones[Math.floor(rng() * tones.length)]!;
    m.beginPath();
    m.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    m.fill();
    m.restore();

    const bv = 110 + Math.floor(rng() * 130);
    b.save();
    b.translate(x, y);
    b.rotate(rot);
    b.fillStyle = `rgb(${bv},${bv},${bv})`;
    b.beginPath();
    b.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    b.fill();
    b.restore();

    const rv = 205 + Math.floor(rng() * 45);
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(x - 1, y - 1, 3, 3);
  }

  return {
    map: finishTexture(cM, anisotropy, { srgb: true, repeat: [1, 4] }),
    bumpMap: finishTexture(cB, anisotropy, { repeat: [1, 4] }),
    roughnessMap: finishTexture(cR, anisotropy, { repeat: [1, 4] }),
  };
}

function createOakSleeper(anisotropy: number) {
  const rng = mulberry32(5171);
  const w = 128;
  const h = 64;
  const [cM, m] = makeCanvas(w, h);
  const [cB, b] = makeCanvas(w, h);

  m.fillStyle = "#6e4f38";
  m.fillRect(0, 0, w, h);
  b.fillStyle = "#7c7c7c";
  b.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    const shade = 86 + Math.floor(Math.sin(y * 0.3) * 14 + rng() * 18);
    m.fillStyle = `rgb(${shade + 18},${shade - 2},${shade - 20})`;
    m.fillRect(0, y, w, 2);
    const bv = 95 + Math.floor(rng() * 60);
    b.fillStyle = `rgb(${bv},${bv},${bv})`;
    b.fillRect(0, y, w, 2);
  }

  for (const px of [18, 96]) {
    m.fillStyle = "#313638";
    m.fillRect(px, 12, 14, 40);
    b.fillStyle = "#d8d8d8";
    b.fillRect(px, 12, 14, 40);
  }

  return {
    map: finishTexture(cM, anisotropy, { srgb: true }),
    bumpMap: finishTexture(cB, anisotropy),
  };
}

function createBrushedSteel(anisotropy: number) {
  const rng = mulberry32(6203);
  const size = 256;
  const [cM, m] = makeCanvas(size, size);
  const [cR, r] = makeCanvas(size, size);

  m.fillStyle = "#9da6aa";
  m.fillRect(0, 0, size, size);
  r.fillStyle = "#484848";
  r.fillRect(0, 0, size, size);

  for (let i = 0; i < 360; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 24 + rng() * 120;
    const light = rng() > 0.45;
    m.fillStyle = light ? "rgba(240,248,252,0.22)" : "rgba(42,48,54,0.2)";
    m.fillRect(x, y, 1.5, len);
    const rv = light ? 42 : 108;
    r.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    r.fillRect(x, y, 2, len);
  }

  return {
    map: finishTexture(cM, anisotropy, { srgb: true, repeat: [1, 3] }),
    roughnessMap: finishTexture(cR, anisotropy, { repeat: [1, 3] }),
  };
}

export function createBayNumberTexture(bayNumber: number, anisotropy: number): CanvasTexture {
  const [c, ctx] = makeCanvas(128, 96);
  ctx.fillStyle = "#1c2225";
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 88, 14);
  ctx.fill();
  ctx.strokeStyle = "#f5b700";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(7, 7, 114, 82, 12);
  ctx.stroke();

  const label = String(bayNumber).padStart(2, "0");
  ctx.fillStyle = "#ffe07d";
  ctx.font = "800 50px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 64, 51);
  return finishTexture(c, anisotropy, { srgb: true });
}

function createLampHaloTexture(): CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, "rgba(255, 240, 190, 0.95)");
  grad.addColorStop(0.35, "rgba(255, 198, 72, 0.45)");
  grad.addColorStop(1.0, "rgba(255, 180, 48, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export function createDepotTextures(bayCount: number, maxAnisotropy = 4): DepotTextureBundle {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  return {
    concrete: createConcrete(aniso),
    ballast: createBallast(aniso),
    oakSleeper: createOakSleeper(aniso),
    brushedSteel: createBrushedSteel(aniso),
    bayPlaques: Array.from({ length: bayCount }, (_, i) => createBayNumberTexture(i + 1, aniso)),
    lampHalo: createLampHaloTexture(),
  };
}

export function disposeDepotTextures(bundle: DepotTextureBundle) {
  const all: CanvasTexture[] = [
    bundle.concrete.map,
    bundle.concrete.bumpMap,
    bundle.concrete.roughnessMap,
    bundle.ballast.map,
    bundle.ballast.bumpMap,
    bundle.ballast.roughnessMap,
    bundle.oakSleeper.map,
    bundle.oakSleeper.bumpMap,
    bundle.brushedSteel.map,
    bundle.brushedSteel.roughnessMap,
    ...bundle.bayPlaques,
    bundle.lampHalo,
  ];
  for (const tex of all) tex.dispose();
}
