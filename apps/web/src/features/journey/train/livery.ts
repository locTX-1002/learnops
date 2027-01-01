import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import { clamp01 } from "./hull";
import { drawDoor, drawWindow } from "./livery-details";
import { drawExhaustSoot, drawGrillesAndWeathering } from "./livery-weather";
import type { LiverySpec } from "./types";

const toCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext("2d")! };
};

const byteVal = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * Vẽ PBR texture bằng Canvas 2D cho một toa tàu: albedo, surface (G=roughness, B=metalness), bump, emissive.
 * Lưu ý UV của `buildLoftedShell` với flipY=true:
 * - v ∈ [0,0.5] là hông phải (+X); y tăng hướng lên trên canvas.
 * - v ∈ [0.5,1] là hông trái (-X); y tăng hướng xuống dưới canvas; chữ số hiệu tự lật để đọc trái→phải.
 */
export function paintLiveryMaterial(spec: LiverySpec, width: number, height: number): MeshStandardMaterial {
  const W = width;
  const H = height;
  const span = Math.max(0.01, spec.to - spec.from);

  const albedo = toCanvas(W, H);
  const surf = toCanvas(W, H);
  const bump = toCanvas(W, H);
  const glow = toCanvas(W, H);
  const [cCtx, sCtx, bCtx, gCtx] = [albedo.ctx, surf.ctx, bump.ctx, glow.ctx];

  cCtx.fillStyle = spec.colors.body;
  cCtx.fillRect(0, 0, W, H);
  sCtx.fillStyle = `rgb(0,${byteVal(spec.bodyRoughness)},${byteVal(spec.bodyMetalness)})`;
  sCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = "rgb(128,128,128)";
  bCtx.fillRect(0, 0, W, H);
  gCtx.fillStyle = "#000000";
  gCtx.fillRect(0, 0, W, H);

  const midSec = spec.sectionAt((spec.from + spec.to) * 0.5);
  const minY = midSec.bottom;
  const maxY = midSec.top;
  const sampleV = (y: number, side: "right" | "left") => {
    const t = clamp01((y - minY) / Math.max(0.01, maxY - minY));
    return side === "right" ? 0.04 + t * 0.42 : 0.96 - t * 0.42;
  };
  const yToCanvas = (y: number, side: "right" | "left") => (1 - sampleV(y, side)) * H;
  const sToCanvas = (s: number) => ((s - spec.from) / span) * W;

  const paintBand = (v0: number, v1: number, col: string, rough: number, metal: number, x0 = 0, x1 = W) => {
    const py0 = (1 - Math.max(v0, v1)) * H;
    const py1 = (1 - Math.min(v0, v1)) * H;
    cCtx.fillStyle = col;
    cCtx.fillRect(x0, py0, x1 - x0, py1 - py0);
    sCtx.fillStyle = `rgb(0,${byteVal(rough)},${byteVal(metal)})`;
    sCtx.fillRect(x0, py0, x1 - x0, py1 - py0);
  };
  const roofVRight = sampleV(spec.roofY, "right");
  const roofVLeft = sampleV(spec.roofY, "left");
  // Tàu cao tốc mũi giọt nước giữ chóp mũi trắng ngà sạch, mái tối chỉ bắt đầu sau chóp.
  const roofX0 = spec.kind === 4 && spec.isLead ? Math.max(0, sToCanvas(4.5)) : 0;
  paintBand(roofVRight, roofVLeft, spec.colors.roof, spec.kind === 4 ? 0.24 : 0.62, 0.22, roofX0, W);
  paintBand(0, sampleV(spec.skirtY, "right"), spec.colors.skirt, spec.kind === 4 ? 0.28 : 0.56, 0.24);
  paintBand(sampleV(spec.skirtY, "left"), 1, spec.colors.skirt, spec.kind === 4 ? 0.28 : 0.56, 0.24);

  for (const side of ["right", "left"] as const) {
    const isRight = side === "right";
    const pxY = (y: number) => yToCanvas(y, side);
    const scaleX = W / span;
    const scaleY = (H * 0.42) / Math.max(0.01, maxY - minY);
    const ySign = isRight ? -1 : 1;

    if (spec.stripe) {
      const { y0, y1, color, thinY } = spec.stripe;
      const [a, b] = [pxY(y0), pxY(y1)];
      cCtx.fillStyle = color;
      cCtx.fillRect(0, Math.min(a, b), W, Math.abs(b - a));
      sCtx.fillStyle = `rgb(0,${byteVal(spec.bodyRoughness * 0.85)},${byteVal(0.18)})`;
      sCtx.fillRect(0, Math.min(a, b), W, Math.abs(b - a));
      if (thinY !== undefined) {
        const ty = pxY(thinY);
        cCtx.fillStyle = spec.colors.line;
        cCtx.fillRect(0, ty - Math.max(1, scaleY * 0.02), W, Math.max(2, scaleY * 0.04));
      }
    }

    const seamTop = pxY(spec.roofY);
    const seamBot = pxY(spec.skirtY);
    const [syMin, syH] = [Math.min(seamTop, seamBot), Math.abs(seamBot - seamTop)];
    const seamStep = spec.kind === 4 ? 4.2 : 2.6;
    for (let s = Math.ceil(spec.from / seamStep) * seamStep; s < spec.to; s += seamStep) {
      const x = sToCanvas(s);
      cCtx.fillStyle = spec.kind === 4 ? "rgba(0,0,0,0.14)" : "rgba(0,0,0,0.34)";
      cCtx.fillRect(x, syMin, 2, syH);
      cCtx.fillStyle = spec.kind === 4 ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.22)";
      cCtx.fillRect(x + 2, syMin, 1.5, syH);
      bCtx.fillStyle = "rgb(50,50,50)";
      bCtx.fillRect(x, syMin, 2, syH);
      if (spec.kind !== 4 && spec.weathering > 0.15) {
        for (let r = 0; r < 11; r++) {
          const ry = syMin + (r + 0.5) * (syH / 11);
          bCtx.fillStyle = "rgb(208,208,208)";
          bCtx.fillRect(x - 3, ry, 2, 2);
          bCtx.fillRect(x + 3.5, ry, 2, 2);
          cCtx.fillStyle = "rgba(0,0,0,0.22)";
          cCtx.fillRect(x - 3, ry + 1.5, 2, 1.2);
          cCtx.fillRect(x + 3.5, ry + 1.5, 2, 1.2);
        }
      }
    }

    // Mép tấm ngang mảnh dưới bệ cửa sổ và gờ mòn sáng dọc máng xối mái.
    if (spec.kind !== 4) {
      const beltY = pxY(1.85);
      cCtx.fillStyle = "rgba(0,0,0,0.24)";
      cCtx.fillRect(0, beltY, W, 1.5);
      cCtx.fillStyle = "rgba(255,255,255,0.16)";
      cCtx.fillRect(0, beltY + 1.5, W, 1);
      bCtx.fillStyle = "rgb(66,66,66)";
      bCtx.fillRect(0, beltY, W, 2);
    }
    cCtx.fillStyle = `rgba(255,248,232,${spec.kind === 4 ? 0.12 : 0.28})`;
    cCtx.fillRect(0, seamTop - 1.5, W, 2.5);
    cCtx.fillStyle = `rgba(0,0,0,${spec.kind === 4 ? 0.12 : 0.28})`;
    cCtx.fillRect(0, seamTop + 1, W, 1.5);

    drawGrillesAndWeathering({ cCtx, sCtx, bCtx, spec, W, H, span, minY, scaleX, scaleY, ySign, pxY, sToCanvas });

    if (spec.extraFlank) {
      spec.extraFlank(cCtx, sCtx, bCtx, (s, y) => ({ x: sToCanvas(s), y: pxY(y) }), scaleX, scaleY, isRight);
    }
    for (const door of spec.doors) {
      drawDoor(cCtx, sCtx, bCtx, gCtx, door, sToCanvas, pxY, scaleX, scaleY, spec.colors.body);
    }
    for (const win of spec.windows) {
      drawWindow(cCtx, sCtx, bCtx, gCtx, win, sToCanvas, pxY, scaleX, scaleY, ySign, spec.weathering);
    }

    const nx = sToCanvas(spec.numberPos.s);
    const ny = pxY(spec.numberPos.y);
    const fontPx = Math.max(10, Math.round((spec.numberPos.size ?? 0.32) * scaleY));
    cCtx.save();
    cCtx.translate(nx, ny);
    if (!isRight) cCtx.scale(-1, -1);
    // Tấm sơn dài ít điểm ảnh hơn theo chiều dọc thân, không bù lại thì chữ bị kéo bè ra.
    cCtx.scale(scaleX / scaleY, 1);
    cCtx.font = `700 ${fontPx}px "Barlow Condensed", "JetBrains Mono", sans-serif`;
    cCtx.textAlign = "center";
    cCtx.textBaseline = "middle";
    cCtx.fillStyle = "rgba(0,0,0,0.4)";
    cCtx.fillText(spec.roadNumber, 1, 1);
    cCtx.fillStyle = spec.numberPos.color ?? "#f5ecda";
    cCtx.fillText(spec.roadNumber, 0, 0);
    cCtx.restore();
  }

  const roofShade = cCtx.createLinearGradient(0, (1 - roofVLeft) * H, 0, (1 - roofVRight) * H);
  roofShade.addColorStop(0, "rgba(0,0,0,0.16)");
  roofShade.addColorStop(0.5, "rgba(255,255,255,0.08)");
  roofShade.addColorStop(1, "rgba(0,0,0,0.16)");
  cCtx.fillStyle = roofShade;
  cCtx.fillRect(roofX0, (1 - roofVLeft) * H, W - roofX0, (roofVLeft - roofVRight) * H);

  drawExhaustSoot(cCtx, sCtx, spec, W, H, span, roofVRight, roofVLeft, sToCanvas);

  const makeTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new CanvasTexture(canvas);
    if (isColor) tex.colorSpace = SRGBColorSpace;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  const finishMap = makeTex(surf.canvas, false);
  return new MeshStandardMaterial({
    map: makeTex(albedo.canvas, true),
    roughnessMap: finishMap,
    metalnessMap: finishMap,
    bumpMap: makeTex(bump.canvas, false),
    bumpScale: spec.kind === 4 ? 0.012 : 0.042,
    emissive: "#ffffff",
    emissiveMap: makeTex(glow.canvas, true),
    emissiveIntensity: spec.kind === 4 ? 0.65 : 0.9,
    roughness: 1,
    metalness: 1,
    envMapIntensity: spec.kind === 4 ? 1.25 : 0.72,
  });
}
