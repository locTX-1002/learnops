export interface Point {
  /** Normalized horizontal coordinate in [0, 1]. */
  x: number;
  /** Normalized vertical coordinate in [0, 1]. */
  y: number;
}

export type Stroke = readonly Point[];

export type OverlapGrade = "empty" | "great" | "good" | "practice";

export interface OverlapMetrics {
  /** Percentage of target glyph covered by the learner's strokes (with small tolerance). */
  coveragePct: number;
  /** Percentage of the learner's ink that falls outside the target glyph neighborhood. */
  outsidePct: number;
  /** Combined F1-based score in [0, 100]. */
  matchScore: number;
  inkPixels: number;
  targetPixels: number;
  hitTargetPixels: number;
  outsideInkPixels: number;
  grade: OverlapGrade;
}

export const DEFAULT_ALPHA_THRESHOLD = 40;
export const DEFAULT_TOLERANCE_RADIUS = 4;

/** Convert RGBA ImageData buffer into a compact 0/1 binary mask using the alpha channel. */
export function rasterizeToBinaryMask(rgba: Uint8ClampedArray | Uint8Array, threshold = DEFAULT_ALPHA_THRESHOLD): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const mask = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    mask[i] = rgba[i * 4 + 3]! > threshold ? 1 : 0;
  }
  return mask;
}

/**
 * Separable square dilation on a binary mask (0/1).
 * Lets slight natural hand jitter count as on-target without rewarding scribbling across the whole pad.
 */
export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(mask);
  const horiz = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const start = Math.max(0, x - radius);
      const end = Math.min(width - 1, x + radius);
      let on = 0;
      for (let kx = start; kx <= end; kx++) {
        if (mask[rowOffset + kx]) {
          on = 1;
          break;
        }
      }
      horiz[rowOffset + x] = on;
    }
  }
  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const start = Math.max(0, y - radius);
      const end = Math.min(height - 1, y + radius);
      let on = 0;
      for (let ky = start; ky <= end; ky++) {
        if (horiz[ky * width + x]) {
          on = 1;
          break;
        }
      }
      out[y * width + x] = on;
    }
  }
  return out;
}

export function gradeOverlap(coveragePct: number, outsidePct: number, inkPixels: number): OverlapGrade {
  if (inkPixels === 0) return "empty";
  if (coveragePct >= 75 && outsidePct <= 30) return "great";
  if (coveragePct >= 50 && outsidePct <= 50) return "good";
  return "practice";
}

/**
 * Compute real pixel overlap between learner ink mask and rendered target glyph mask.
 * Both masks must have length `width * height` with 0/1 values (or raw alpha values if `isAlphaBuffer` is false,
 * pass binary masks produced by `rasterizeToBinaryMask`).
 */
export function computeInkOverlap(
  userMask: Uint8Array,
  targetMask: Uint8Array,
  width: number,
  height: number,
  toleranceRadius = DEFAULT_TOLERANCE_RADIUS,
): OverlapMetrics {
  const total = width * height;
  if (userMask.length !== total || targetMask.length !== total) {
    throw new Error(`Mask size mismatch: expected ${total}, got ${userMask.length} and ${targetMask.length}`);
  }

  let inkPixels = 0;
  let targetPixels = 0;
  for (let i = 0; i < total; i++) {
    if (userMask[i]) inkPixels++;
    if (targetMask[i]) targetPixels++;
  }

  if (inkPixels === 0 || targetPixels === 0) {
    return {
      coveragePct: 0,
      outsidePct: 0,
      matchScore: 0,
      inkPixels,
      targetPixels,
      hitTargetPixels: 0,
      outsideInkPixels: 0,
      grade: "empty",
    };
  }

  const dilatedUser = dilateMask(userMask, width, height, toleranceRadius);
  const dilatedTarget = dilateMask(targetMask, width, height, toleranceRadius);

  let hitTargetPixels = 0;
  let outsideInkPixels = 0;
  for (let i = 0; i < total; i++) {
    if (targetMask[i] && dilatedUser[i]) hitTargetPixels++;
    if (userMask[i] && !dilatedTarget[i]) outsideInkPixels++;
  }

  const coverageRatio = hitTargetPixels / targetPixels;
  const outsideRatio = outsideInkPixels / inkPixels;
  const precisionRatio = 1 - outsideRatio;

  const coveragePct = Math.round(coverageRatio * 100);
  const outsidePct = Math.round(outsideRatio * 100);
  const matchScore =
    precisionRatio + coverageRatio > 0
      ? Math.round(((2 * precisionRatio * coverageRatio) / (precisionRatio + coverageRatio)) * 100)
      : 0;

  return {
    coveragePct,
    outsidePct,
    matchScore,
    inkPixels,
    targetPixels,
    hitTargetPixels,
    outsideInkPixels,
    grade: gradeOverlap(coveragePct, outsidePct, inkPixels),
  };
}
