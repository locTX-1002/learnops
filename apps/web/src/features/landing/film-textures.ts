// Procedural offline PBR & LearnOps domain textures for the 4-shot 3D landing film.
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
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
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

export interface PbrSet {
  map: CanvasTexture;
  bumpMap: CanvasTexture;
  roughnessMap?: CanvasTexture;
}

export interface FilmTextureBundle {
  concrete: PbrSet;
  ballast: PbrSet;
  oakSleeper: { map: CanvasTexture; bumpMap: CanvasTexture };
  brushedSteel: { map: CanvasTexture; roughnessMap: CanvasTexture };
  knowledgeCards: CanvasTexture[];
  gateSigns: CanvasTexture[];
  carBadges: CanvasTexture[];
  ledBoard: CanvasTexture;
  heatmapWall: CanvasTexture;
  anamorphicFlare: CanvasTexture;
  spark: CanvasTexture;
}

function createConcretePbr(anisotropy: number): PbrSet {
  const rng = mulberry32(1013);
  const size = 512;
  const [cMap, ctxM] = makeCanvas(size, size);
  const [cBump, ctxB] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);

  ctxM.fillStyle = "#34343c";
  ctxM.fillRect(0, 0, size, size);
  ctxB.fillStyle = "#808080";
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = "#c8c8c8";
  ctxR.fillRect(0, 0, size, size);

  // Tonal blotches & weathered mineral variation.
  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 18 + rng() * 52;
    const v = 42 + Math.floor(rng() * 28);
    const a = 0.08 + rng() * 0.14;
    const grad = ctxM.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, `rgba(${v},${v + 1},${v + 7},${a})`);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctxM.fillStyle = grad;
    ctxM.beginPath();
    ctxM.arc(x, y, r, 0, Math.PI * 2);
    ctxM.fill();

    const rv = 165 + Math.floor(rng() * 70);
    ctxR.fillStyle = `rgba(${rv},${rv},${rv},0.16)`;
    ctxR.beginPath();
    ctxR.arc(x, y, r * 0.75, 0, Math.PI * 2);
    ctxR.fill();
  }

  // Fine sand grain aggregate.
  for (let i = 0; i < 2600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const sz = 1 + rng() * 2.2;
    const bright = rng() > 0.5 ? 1 : -1;
    ctxM.fillStyle = bright > 0 ? "rgba(110,112,124,0.16)" : "rgba(18,18,22,0.22)";
    ctxM.fillRect(x, y, sz, sz);
    ctxB.fillStyle = bright > 0 ? "rgba(185,185,185,0.28)" : "rgba(75,75,75,0.28)";
    ctxB.fillRect(x, y, sz, sz);
  }

  // Architectural expansion joints & form-tie holes.
  for (let y = 0; y < size; y += 128) {
    ctxM.fillStyle = "rgba(14,14,18,0.58)";
    ctxM.fillRect(0, y, size, 3);
    ctxM.fillStyle = "rgba(96,98,112,0.24)";
    ctxM.fillRect(0, y + 3, size, 2);
    ctxB.fillStyle = "rgba(25,25,25,0.85)";
    ctxB.fillRect(0, y, size, 3);
  }
  for (let x = 0; x < size; x += 256) {
    ctxM.fillStyle = "rgba(16,16,20,0.45)";
    ctxM.fillRect(x, 0, 2, size);
    ctxB.fillStyle = "rgba(35,35,35,0.75)";
    ctxB.fillRect(x, 0, 2, size);
  }
  for (let row = 64; row < size; row += 128) {
    for (let col = 64; col < size; col += 128) {
      ctxM.fillStyle = "rgba(16,16,22,0.65)";
      ctxM.beginPath();
      ctxM.arc(col, row, 4, 0, Math.PI * 2);
      ctxM.fill();
      ctxB.fillStyle = "#202020";
      ctxB.beginPath();
      ctxB.arc(col, row, 4, 0, Math.PI * 2);
      ctxB.fill();
    }
  }

  return {
    map: finishTexture(cMap, anisotropy, { srgb: true, repeat: [2, 16] }),
    bumpMap: finishTexture(cBump, anisotropy, { repeat: [2, 16] }),
    roughnessMap: finishTexture(cRough, anisotropy, { repeat: [2, 16] }),
  };
}

function createBallastPbr(anisotropy: number): PbrSet {
  const rng = mulberry32(2027);
  const size = 512;
  const [cMap, ctxM] = makeCanvas(size, size);
  const [cBump, ctxB] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);

  ctxM.fillStyle = "#1c1c22";
  ctxM.fillRect(0, 0, size, size);
  ctxB.fillStyle = "#484848";
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = "#ececec";
  ctxR.fillRect(0, 0, size, size);

  const tones = ["#323139", "#3f3b3a", "#2b2c34", "#4a4440", "#554c46", "#26252b"];
  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 2.6 + rng() * 5.2;
    const ry = 2.0 + rng() * 4.4;
    const rot = rng() * Math.PI;
    const color = tones[Math.floor(rng() * tones.length)]!;

    ctxM.save();
    ctxM.translate(x, y);
    ctxM.rotate(rot);
    ctxM.fillStyle = color;
    ctxM.beginPath();
    ctxM.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctxM.fill();
    ctxM.fillStyle = "rgba(255,235,205,0.08)";
    ctxM.beginPath();
    ctxM.ellipse(-rx * 0.25, -ry * 0.28, rx * 0.55, ry * 0.45, 0, 0, Math.PI * 2);
    ctxM.fill();
    ctxM.restore();

    const bv = 115 + Math.floor(rng() * 125);
    ctxB.save();
    ctxB.translate(x, y);
    ctxB.rotate(rot);
    ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
    ctxB.beginPath();
    ctxB.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctxB.fill();
    ctxB.restore();

    const rv = 205 + Math.floor(rng() * 45);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x - 2, y - 2, 4, 4);
  }

  return {
    map: finishTexture(cMap, anisotropy, { srgb: true, repeat: [1, 24] }),
    bumpMap: finishTexture(cBump, anisotropy, { repeat: [1, 24] }),
    roughnessMap: finishTexture(cRough, anisotropy, { repeat: [1, 24] }),
  };
}

function createOakSleeperPbr(anisotropy: number): { map: CanvasTexture; bumpMap: CanvasTexture } {
  const rng = mulberry32(3049);
  const w = 256;
  const h = 128;
  const [cMap, ctxM] = makeCanvas(w, h);
  const [cBump, ctxB] = makeCanvas(w, h);

  ctxM.fillStyle = "#3a2c22";
  ctxM.fillRect(0, 0, w, h);
  ctxB.fillStyle = "#7a7a7a";
  ctxB.fillRect(0, 0, w, h);

  // Horizontal wood grain streaks.
  for (let y = 0; y < h; y += 2) {
    const shade = 44 + Math.floor(Math.sin(y * 0.28) * 10 + rng() * 16);
    ctxM.fillStyle = `rgb(${shade + 14},${shade + 2},${shade - 6})`;
    ctxM.fillRect(0, y, w, 2);
    const bv = 90 + Math.floor(rng() * 65);
    ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
    ctxB.fillRect(0, y, w, 2);
  }

  // Steel fastener tie plates beneath left/right rail seats.
  for (const px of [38, 194]) {
    ctxM.fillStyle = "#1c1f24";
    ctxM.fillRect(px, 24, 24, 80);
    ctxM.fillStyle = "#4c535e";
    ctxM.fillRect(px + 2, 26, 20, 4);
    ctxB.fillStyle = "#d8d8d8";
    ctxB.fillRect(px, 24, 24, 80);
    // Bolt heads.
    for (const bx of [px + 5, px + 19]) {
      for (const by of [34, 94]) {
        ctxM.fillStyle = "#6e7680";
        ctxM.beginPath();
        ctxM.arc(bx, by, 3, 0, Math.PI * 2);
        ctxM.fill();
        ctxB.fillStyle = "#ffffff";
        ctxB.beginPath();
        ctxB.arc(bx, by, 3, 0, Math.PI * 2);
        ctxB.fill();
      }
    }
  }

  return {
    map: finishTexture(cMap, anisotropy, { srgb: true }),
    bumpMap: finishTexture(cBump, anisotropy),
  };
}

function createBrushedSteelPbr(anisotropy: number): { map: CanvasTexture; roughnessMap: CanvasTexture } {
  const rng = mulberry32(4073);
  const w = 256;
  const h = 256;
  const [cMap, ctxM] = makeCanvas(w, h);
  const [cRough, ctxR] = makeCanvas(w, h);

  ctxM.fillStyle = "#c2ccd6";
  ctxM.fillRect(0, 0, w, h);
  ctxR.fillStyle = "#4a4a4a";
  ctxR.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    const x = rng() * w;
    const len = 30 + rng() * 140;
    const y = rng() * h;
    const light = rng() > 0.45;
    ctxM.fillStyle = light ? "rgba(245,250,255,0.22)" : "rgba(62,70,82,0.2)";
    ctxM.fillRect(x, y, 1.5, len);
    const rv = light ? 42 : 108;
    ctxR.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    ctxR.fillRect(x, y, 2, len);
  }

  return {
    map: finishTexture(cMap, anisotropy, { srgb: true, repeat: [1, 18] }),
    roughnessMap: finishTexture(cRough, anisotropy, { repeat: [1, 18] }),
  };
}

interface CardSpec {
  code: string;
  label: string;
  accent: string;
  sub: string;
}

const KNOWLEDGE_CARD_SPECS_VI: readonly CardSpec[] = [
  { code: "TỪNG TUẦN", label: "Lộ trình", accent: "#f5b800", sub: "6 khóa có sẵn" },
  { code: "SQL · ERD", label: "Fullstack .NET", accent: "#ffaa3b", sub: "29 bài · API và DB" },
  { code: "CI/CD · K8S", label: "DevOps", accent: "#4ca8ff", sub: "28 bài · Hạ tầng" },
  { code: "PROMPT LAB", label: "AI Engineer", accent: "#ff6b8b", sub: "25 bài · An toàn" },
  { code: "你好 · nǐ hǎo", label: "Tiếng Trung", accent: "#34e89e", sub: "17 bài · Thanh điệu" },
  { code: "あ/ア · KANA", label: "Tiếng Nhật, Anh", accent: "#4fe0c5", sub: "Luyện nói · Tập viết" },
];

const KNOWLEDGE_CARD_SPECS: readonly CardSpec[] = [
  { code: "WEEK BY WEEK", label: "Roadmaps", accent: "#f5b800", sub: "6 ready-made courses" },
  { code: "SQL · ERD", label: "Fullstack .NET", accent: "#ffaa3b", sub: "29 lessons · API + DB" },
  { code: "CI/CD · K8S", label: "DevOps Track", accent: "#4ca8ff", sub: "28 lessons · Infra" },
  { code: "PROMPT LAB", label: "AI Engineer", accent: "#ff6b8b", sub: "25 lessons · Safety" },
  { code: "你好 · nǐ hǎo", label: "Chinese", accent: "#34e89e", sub: "17 lessons · Tone Track" },
  { code: "あ/ア · KANA", label: "JP & English", accent: "#4fe0c5", sub: "Speaking · Stroke Pad" },
];

function createKnowledgeCardTexture(spec: CardSpec, anisotropy: number): CanvasTexture {
  const [c, ctx] = makeCanvas(384, 224);
  const bg = ctx.createLinearGradient(0, 0, 384, 224);
  bg.addColorStop(0, "rgba(18, 22, 34, 0.94)");
  bg.addColorStop(1, "rgba(28, 30, 46, 0.88)");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(6, 6, 372, 212, 20);
  ctx.fill();

  // Accent rim glow.
  ctx.strokeStyle = spec.accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 8, 368, 208, 18);
  ctx.stroke();

  // Top accent strip.
  ctx.fillStyle = spec.accent;
  ctx.fillRect(28, 30, 68, 6);

  // Subtle horizontal circuit grid lines.
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let y = 58; y < 200; y += 26) {
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(356, y);
    ctx.stroke();
  }

  ctx.fillStyle = spec.accent;
  ctx.font = "700 20px system-ui, -apple-system, sans-serif";
  ctx.fillText(spec.label.toUpperCase(), 28, 68);

  ctx.fillStyle = "#f8f5ee";
  ctx.font = "800 38px system-ui, -apple-system, sans-serif";
  ctx.fillText(spec.code, 28, 128);

  ctx.fillStyle = "rgba(235, 228, 216, 0.82)";
  ctx.font = "500 20px system-ui, -apple-system, sans-serif";
  ctx.fillText(spec.sub, 28, 178);

  return finishTexture(c, anisotropy, { srgb: true });
}

const GATE_SIGNS_VI = ["TUẦN 1 · NỀN TẢNG", "TUẦN 4 · 15 TRÒ CHƠI", "TUẦN 8 · ÔN THẺ", "TUẦN 10 · VỀ ĐÍCH"] as const;

const isVietnamese = () => document.documentElement.lang === "vi";

const GATE_SIGNS = [
  "W1 · FOUNDATION",
  "W4 · 15 MINI-GAMES",
  "W8 · FSRS-5 REVIEW",
  "W10 · MASTERY",
] as const;

function createGateSignTexture(text: string, anisotropy: number): CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = "#101319";
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = "#f5b800";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  // Subtle dot-matrix horizontal scanlines.
  ctx.fillStyle = "rgba(245,184,0,0.05)";
  for (let y = 16; y < 116; y += 8) ctx.fillRect(16, y, 480, 2);

  ctx.fillStyle = "#ffd966";
  ctx.font = "800 38px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 66);

  return finishTexture(c, anisotropy, { srgb: true });
}

const CAR_BADGES: readonly { text: string; accent: string }[] = [
  { text: ".NET", accent: "#f5b800" },
  { text: "DEVOPS", accent: "#4ca8ff" },
  { text: "AI LAB", accent: "#ff6b8b" },
  { text: "中文", accent: "#34e89e" },
  { text: "日本語", accent: "#4fe0c5" },
  { text: "ENGLISH", accent: "#ffd27a" },
];

function createCarBadgeTexture(text: string, accent: string, anisotropy: number): CanvasTexture {
  const [c, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = "#101318";
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 88, 12);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 84, 10);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = "800 40px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 50);

  return finishTexture(c, anisotropy, { srgb: true });
}

function createStationLedBoardTexture(anisotropy: number): CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 256);
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, 1024, 256);

  // Outer brushed aluminum frame.
  ctx.strokeStyle = "#f5b800";
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 236);

  // Subtle LED matrix grid.
  ctx.fillStyle = "rgba(255, 198, 70, 0.05)";
  for (let y = 20; y < 236; y += 8) {
    for (let x = 20; x < 1004; x += 8) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  ctx.fillStyle = "#ffd66b";
  ctx.font = "800 50px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("LEARNOPS EXPRESS", 48, 92);

  ctx.fillStyle = "#e8e3d9";
  ctx.font = "700 32px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("6 TRACKS · 127 LESSONS · FSRS-5 LIVE", 48, 174);

  // Green ON TIME indicator pill.
  ctx.fillStyle = "#0f3d2e";
  ctx.beginPath();
  ctx.roundRect(748, 48, 224, 62, 31);
  ctx.fill();
  ctx.strokeStyle = "#34e89e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(748, 48, 224, 62, 31);
  ctx.stroke();
  ctx.fillStyle = "#34e89e";
  ctx.font = "800 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText("● ON TIME", 860, 89);

  return finishTexture(c, anisotropy, { srgb: true });
}

function createHeatmapWallTexture(anisotropy: number): CanvasTexture {
  const rng = mulberry32(8821);
  const [c, ctx] = makeCanvas(512, 192);
  ctx.fillStyle = "#0e1218";
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = "#34e89e";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 184);

  ctx.fillStyle = "#dce6e1";
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("90-DAY ACTIVITY HEATMAP · STREAK ACTIVE", 22, 32);

  const palette = ["#18222a", "#174b3e", "#1e7a5c", "#34c78a", "#f5b800"];
  const cols = 13;
  const rows = 7;
  const cell = 24;
  const gap = 8;
  const startX = 24;
  const startY = 48;

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const r = rng() + col * 0.035;
      const lvl = r > 1.05 ? 4 : r > 0.78 ? 3 : r > 0.52 ? 2 : r > 0.25 ? 1 : 0;
      ctx.fillStyle = palette[lvl]!;
      ctx.beginPath();
      ctx.roundRect(startX + col * (cell + gap), startY + row * (14 + 4), cell, 13, 3);
      ctx.fill();
    }
  }

  return finishTexture(c, anisotropy, { srgb: true });
}

function createAnamorphicFlareTexture(): CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.clearRect(0, 0, 512, 128);

  // Horizontal anamorphic gold-to-cyan cinema streak.
  const horiz = ctx.createLinearGradient(0, 64, 512, 64);
  horiz.addColorStop(0.0, "rgba(110, 195, 255, 0)");
  horiz.addColorStop(0.28, "rgba(165, 212, 255, 0.35)");
  horiz.addColorStop(0.45, "rgba(255, 226, 138, 0.85)");
  horiz.addColorStop(0.5, "rgba(255, 252, 232, 1.0)");
  horiz.addColorStop(0.55, "rgba(255, 226, 138, 0.85)");
  horiz.addColorStop(0.72, "rgba(165, 212, 255, 0.35)");
  horiz.addColorStop(1.0, "rgba(110, 195, 255, 0)");
  ctx.fillStyle = horiz;
  ctx.fillRect(0, 58, 512, 12);

  // Soft vertical core bloom.
  const bloom = ctx.createRadialGradient(256, 64, 4, 256, 64, 62);
  bloom.addColorStop(0.0, "rgba(255, 252, 228, 0.95)");
  bloom.addColorStop(0.32, "rgba(255, 206, 92, 0.42)");
  bloom.addColorStop(1.0, "rgba(255, 180, 64, 0)");
  ctx.fillStyle = bloom;
  ctx.beginPath();
  ctx.arc(256, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createSparkTexture(): CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, "rgba(255, 255, 238, 1.0)");
  g.addColorStop(0.28, "rgba(255, 210, 88, 0.9)");
  g.addColorStop(0.65, "rgba(255, 142, 42, 0.3)");
  g.addColorStop(1.0, "rgba(255, 120, 28, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export function createFilmTextures(maxAnisotropy: number): FilmTextureBundle {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  return {
    concrete: createConcretePbr(aniso),
    ballast: createBallastPbr(aniso),
    oakSleeper: createOakSleeperPbr(aniso),
    brushedSteel: createBrushedSteelPbr(aniso),
    knowledgeCards: (isVietnamese() ? KNOWLEDGE_CARD_SPECS_VI : KNOWLEDGE_CARD_SPECS).map((spec) => createKnowledgeCardTexture(spec, aniso)),
    gateSigns: (isVietnamese() ? GATE_SIGNS_VI : GATE_SIGNS).map((sign) => createGateSignTexture(sign, aniso)),
    carBadges: CAR_BADGES.map((badge) => createCarBadgeTexture(badge.text, badge.accent, aniso)),
    ledBoard: createStationLedBoardTexture(aniso),
    heatmapWall: createHeatmapWallTexture(aniso),
    anamorphicFlare: createAnamorphicFlareTexture(),
    spark: createSparkTexture(),
  };
}

export function disposeFilmTextures(bundle: FilmTextureBundle) {
  const all: (CanvasTexture | undefined)[] = [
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
    ...bundle.knowledgeCards,
    ...bundle.gateSigns,
    ...bundle.carBadges,
    bundle.ledBoard,
    bundle.heatmapWall,
    bundle.anamorphicFlare,
    bundle.spark,
  ];
  for (const tex of all) tex?.dispose();
}
