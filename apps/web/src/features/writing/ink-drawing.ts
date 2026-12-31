import type { WritingLang } from "./writing-decks";
import {
  DEFAULT_TOLERANCE_RADIUS,
  computeInkOverlap,
  rasterizeToBinaryMask,
  type OverlapMetrics,
  type Stroke,
} from "./writing-score";

const SCORE_SIZE = 160;
const STROKE_WIDTH_RATIO = 0.052;
const GLYPH_SIZE_RATIO = 0.74;

const FONT_STACK_BY_LANG: Record<WritingLang, string> = {
  "zh-CN":
    '"Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", "Source Han Sans SC", "WenQuanYi Zen Hei", sans-serif',
  "ja-JP": '"Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", "Meiryo", "Source Han Sans", sans-serif',
};

export function drawGuideGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: string,
  lang: WritingLang,
  size: number,
  color: string,
  alpha: number,
) {
  ctx.clearRect(0, 0, size, size);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `500 ${Math.round(size * GLYPH_SIZE_RATIO)}px ${FONT_STACK_BY_LANG[lang]}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(glyph, size / 2, size / 2 + size * 0.025);
  ctx.restore();
}

export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  size: number,
  color: string,
) {
  ctx.clearRect(0, 0, size, size);
  if (strokes.length === 0) return;
  const lineWidth = Math.max(2, size * STROKE_WIDTH_RATIO);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const first = stroke[0]!;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(first.x * size, first.y * size, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(first.x * size, first.y * size);
    for (let i = 1; i < stroke.length - 1; i++) {
      const curr = stroke[i]!;
      const next = stroke[i + 1]!;
      const midX = ((curr.x + next.x) / 2) * size;
      const midY = ((curr.y + next.y) / 2) * size;
      ctx.quadraticCurveTo(curr.x * size, curr.y * size, midX, midY);
    }
    const last = stroke[stroke.length - 1]!;
    ctx.lineTo(last.x * size, last.y * size);
    ctx.stroke();
  }
  ctx.restore();
}

/** Chấm độ khớp giữa nét của người học và hình chữ mẫu. */
export function scoreStrokesAgainstGlyph(strokes: readonly Stroke[], glyph: string, lang: WritingLang): OverlapMetrics {
  const userCanvas = document.createElement("canvas");
  userCanvas.width = SCORE_SIZE;
  userCanvas.height = SCORE_SIZE;
  const userCtx = userCanvas.getContext("2d");

  const targetCanvas = document.createElement("canvas");
  targetCanvas.width = SCORE_SIZE;
  targetCanvas.height = SCORE_SIZE;
  const targetCtx = targetCanvas.getContext("2d");

  if (!userCtx || !targetCtx) {
    return {
      coveragePct: 0,
      outsidePct: 0,
      matchScore: 0,
      inkPixels: 0,
      targetPixels: 0,
      hitTargetPixels: 0,
      outsideInkPixels: 0,
      grade: "empty",
    };
  }

  drawStrokes(userCtx, strokes, SCORE_SIZE, "#000000");
  drawGuideGlyph(targetCtx, glyph, lang, SCORE_SIZE, "#000000", 1);

  const userMask = rasterizeToBinaryMask(userCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);
  const targetMask = rasterizeToBinaryMask(targetCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);

  return computeInkOverlap(userMask, targetMask, SCORE_SIZE, SCORE_SIZE, DEFAULT_TOLERANCE_RADIUS);
}

/** Màu chữ đã tính xong của canvas. Canvas không hiểu `light-dark()`, nên không đọc thẳng biến màu được. */
export const inkColorOf = (canvas: HTMLCanvasElement) => getComputedStyle(canvas).color;
