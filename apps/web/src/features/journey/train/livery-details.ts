import { clamp01 } from "./hull";
import type { DoorDef, WindowDef } from "./types";

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const mixHex = (a: string, b: string, t: number) => {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const k = clamp01(t);
  return `rgb(${Math.round(ar + (br - ar) * k)},${Math.round(ag + (bg - ag) * k)},${Math.round(ab + (bb - ab) * k)})`;
};

const roundedRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
};

/** Vẽ cửa hành khách, cửa trượt đôi hoặc cửa gỗ có khe lõm, tay nắm và kính cửa. */
export function drawDoor(
  cCtx: CanvasRenderingContext2D,
  sCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  gCtx: CanvasRenderingContext2D,
  door: DoorDef,
  sToX: (s: number) => number,
  yToY: (y: number) => number,
  scaleX: number,
  scaleY: number,
  bodyColor: string,
): void {
  const x0 = sToX(door.s - door.halfS);
  const x1 = sToX(door.s + door.halfS);
  const y0 = Math.min(yToY(door.bottomY), yToY(door.topY));
  const y1 = Math.max(yToY(door.bottomY), yToY(door.topY));
  const w = Math.max(3, x1 - x0);
  const h = Math.max(6, y1 - y0);
  // Hông trái vẽ lộn đầu trên tấm sơn, nên phải tính từ đỉnh cửa chứ không tính từ mép trên của ảnh.
  const isFlipped = yToY(door.topY) > yToY(door.bottomY);
  const fromTop = (at: number, tall: number) => (isFlipped ? y1 - h * at - tall : y0 + h * at);

  cCtx.fillStyle = door.style === "wood" ? "#7a4424" : mixHex(bodyColor, "#181a1c", 0.14);
  roundedRect(cCtx, x0, y0, w, h, 3);
  cCtx.fill();
  cCtx.strokeStyle = "rgba(0,0,0,0.68)";
  cCtx.lineWidth = Math.max(1.2, scaleX * 0.045);
  cCtx.stroke();
  bCtx.strokeStyle = "rgb(36,36,36)";
  bCtx.lineWidth = 2;
  roundedRect(bCtx, x0, y0, w, h, 3);
  bCtx.stroke();

  if (door.style === "double") {
    cCtx.fillStyle = "rgba(0,0,0,0.75)";
    cCtx.fillRect((x0 + x1) / 2 - 1, y0, 2, h);
    bCtx.fillStyle = "rgb(30,30,30)";
    bCtx.fillRect((x0 + x1) / 2 - 1, y0, 2, h);
  }
  if (door.style === "wood") {
    cCtx.strokeStyle = "rgba(42,20,8,0.55)";
    cCtx.lineWidth = 1;
    for (let k = 1; k < 4; k++) cCtx.strokeRect(x0 + (w * k) / 4, fromTop(0.45, h * 0.5), 0.5, h * 0.5);
    sCtx.fillStyle = "rgb(0,185,0)";
    sCtx.fillRect(x0, y0, w, h);
  }
  cCtx.fillStyle = door.style === "wood" ? "#d5a94c" : "#c8cdd0";
  const grip = Math.max(4, scaleY * 0.22);
  cCtx.fillRect(x0 + w * 0.78, fromTop(0.56, grip), Math.max(1.5, scaleX * 0.05), grip);
  if (door.hasWindow) {
    const ww = w * (door.style === "double" ? 0.3 : 0.48);
    const wh = h * 0.32;
    const top = fromTop(0.14, wh);
    const panes = door.style === "double" ? [x0 + w * 0.11, x0 + w * 0.59] : [x0 + (w - ww) / 2];
    for (const px of panes) {
      cCtx.fillStyle = "#2c241b";
      cCtx.fillRect(px, top, ww, wh);
      gCtx.fillStyle = "#6c481f";
      gCtx.fillRect(px + 1, top + 1, ww - 2, wh - 2);
      sCtx.fillStyle = "rgb(0,26,95)";
      sCtx.fillRect(px, top, ww, wh);
    }
  }
}

/** Vẽ cửa sổ có gioăng cao su, ánh đèn ấm/lạnh không đều, bóng ghế & hành khách, vệt nước mưa mờ. */
export function drawWindow(
  cCtx: CanvasRenderingContext2D,
  sCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  gCtx: CanvasRenderingContext2D,
  win: WindowDef,
  sToX: (s: number) => number,
  yToY: (y: number) => number,
  scaleX: number,
  scaleY: number,
  ySign: number,
  weathering: number,
): void {
  const x0 = sToX(win.s - win.halfS);
  const x1 = sToX(win.s + win.halfS);
  const y0 = Math.min(yToY(win.y - win.halfY), yToY(win.y + win.halfY));
  const y1 = Math.max(yToY(win.y - win.halfY), yToY(win.y + win.halfY));
  const w = Math.max(3, x1 - x0);
  const h = Math.max(3, y1 - y0);
  const r = (win.radius ?? 0.1) * Math.min(scaleX, scaleY);
  const seed = win.seed ?? Math.round(win.s * 13);
  const bright = 0.55 + hash(seed) * 0.45;

  cCtx.fillStyle = "#16191c";
  roundedRect(cCtx, x0 - 1.5, y0 - 1.5, w + 3, h + 3, r + 1.5);
  cCtx.fill();
  bCtx.fillStyle = "rgb(52,52,52)";
  roundedRect(bCtx, x0 - 1, y0 - 1, w + 2, h + 2, r + 1);
  bCtx.fill();

  const isCool = win.tone === "cool";
  const isCab = win.tone === "cab";
  const isDim = win.tone === "dim" || (!isCab && hash(seed + 7) < 0.22);
  const ig = cCtx.createLinearGradient(0, y0, 0, y1);
  if (isCool) {
    ig.addColorStop(0, `rgba(110,208,236,${0.65 * bright})`);
    ig.addColorStop(1, "rgba(18,44,62,0.95)");
  } else if (isCab) {
    // Buồng lái: ánh đèn vàng ấm dịu mờ, thấy bóng người lái & bàn điều khiển (không đen kịt, không chói).
    ig.addColorStop(0, "rgba(214,166,98,0.82)");
    ig.addColorStop(0.58, "rgba(142,92,46,0.82)");
    ig.addColorStop(1, "rgba(38,28,22,0.95)");
  } else {
    ig.addColorStop(0, isDim ? "rgba(68,54,36,0.95)" : `rgba(246,198,118,${0.86 * bright})`);
    ig.addColorStop(0.65, isDim ? "rgba(28,28,32,0.98)" : `rgba(160,104,46,${0.8 * bright})`);
    ig.addColorStop(1, "rgba(24,22,20,0.98)");
  }
  cCtx.save();
  roundedRect(cCtx, x0, y0, w, h, r);
  cCtx.clip();
  cCtx.fillStyle = ig;
  cCtx.fillRect(x0, y0, w, h);

  if (isCab) {
    // Ở hông phải (ySign=-1) đầu tàu nằm bên trái (x nhỏ hơn); hông trái (ySign=+1) lật trục y.
    const drX = x0 + w * 0.56;
    const drY = ySign < 0 ? y0 : y1;
    const dir = ySign < 0 ? 1 : -1;
    cCtx.fillStyle = "rgba(24,18,16,0.88)";
    // Bàn điều khiển dốc phía trước lái tàu.
    cCtx.fillRect(x0 + w * 0.04, drY + dir * h * 0.68, w * 0.28, dir * h * 0.34);
    // Bóng người lái (đầu + mũ lưỡi trai + vai & tay cầm cần ga).
    cCtx.beginPath();
    cCtx.arc(drX, drY + dir * h * 0.42, Math.max(2.5, h * 0.14), 0, Math.PI * 2);
    cCtx.fill();
    cCtx.fillRect(drX - h * 0.2, drY + dir * h * 0.34, h * 0.26, dir * h * 0.055);
    cCtx.fillRect(drX - h * 0.18, drY + dir * h * 0.54, h * 0.36, dir * h * 0.48);
    // Thanh chia cửa lùa mảnh.
    cCtx.fillStyle = "rgba(18,22,26,0.72)";
    cCtx.fillRect(x0 + w * 0.48, y0, Math.max(1.5, w * 0.04), h);
  } else if (!isCool && w > 8) {
    cCtx.fillStyle = "rgba(22,16,14,0.68)";
    cCtx.fillRect(x0 + w * 0.14, y0 + h * 0.54, w * 0.24, h * 0.46);
    cCtx.fillRect(x0 + w * 0.62, y0 + h * 0.52, w * 0.24, h * 0.48);
    if (hash(seed + 31) > 0.42) {
      const px = x0 + (hash(seed + 19) > 0.5 ? w * 0.26 : w * 0.72);
      cCtx.fillStyle = "rgba(18,14,14,0.82)";
      cCtx.beginPath();
      cCtx.arc(px, y0 + h * 0.42, Math.max(2, h * 0.14), 0, Math.PI * 2);
      cCtx.fill();
      cCtx.fillRect(px - h * 0.18, y0 + h * 0.54, h * 0.36, h * 0.46);
    }
  }
  cCtx.fillStyle = "rgba(210,235,255,0.22)";
  cCtx.beginPath();
  cCtx.moveTo(x0 + w * 0.1, y0);
  cCtx.lineTo(x0 + w * 0.36, y0);
  cCtx.lineTo(x0 + w * 0.08, y1);
  cCtx.lineTo(x0 - w * 0.06, y1);
  cCtx.fill();
  cCtx.restore();

  gCtx.save();
  roundedRect(gCtx, x0 + 1, y0 + 1, Math.max(1, w - 2), Math.max(1, h - 2), r);
  gCtx.clip();
  const eg = gCtx.createLinearGradient(0, y0, 0, y1);
  if (isCool) {
    eg.addColorStop(0, `rgba(60,185,220,${0.62 * bright})`);
    eg.addColorStop(1, "rgba(10,32,48,0.18)");
  } else if (isCab) {
    eg.addColorStop(0, "rgba(208,154,78,0.36)");
    eg.addColorStop(0.65, "rgba(142,90,40,0.2)");
    eg.addColorStop(1, "rgba(42,26,12,0.08)");
  } else {
    eg.addColorStop(0, isDim ? "rgba(42,30,14,0.2)" : `rgba(248,182,88,${0.56 * bright})`);
    eg.addColorStop(1, "rgba(30,18,8,0.1)");
  }
  gCtx.fillStyle = eg;
  gCtx.fillRect(x0, y0, w, h);
  gCtx.restore();

  sCtx.fillStyle = "rgb(0,22,70)";
  roundedRect(sCtx, x0, y0, w, h, r);
  sCtx.fill();

  if (weathering > 0.2) {
    const sillY = ySign < 0 ? y1 : y0;
    const streakH = Math.max(6, scaleY * 0.58);
    const sg = cCtx.createLinearGradient(0, sillY, 0, sillY - ySign * streakH);
    sg.addColorStop(0, `rgba(38,28,20,${weathering * 0.42})`);
    sg.addColorStop(1, "rgba(38,28,20,0)");
    cCtx.fillStyle = sg;
    cCtx.fillRect(x0 + 2, Math.min(sillY, sillY - ySign * streakH), Math.max(2.5, w * 0.28), streakH);
    cCtx.fillRect(x0 + w * 0.42, Math.min(sillY, sillY - ySign * streakH * 0.65), Math.max(2, w * 0.14), streakH * 0.65);
    cCtx.fillRect(x1 - w * 0.26, Math.min(sillY, sillY - ySign * streakH * 0.85), Math.max(2.5, w * 0.22), streakH * 0.85);
  }
}
