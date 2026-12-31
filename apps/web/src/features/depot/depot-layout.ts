import type { CourseStatus } from "@/features/roadmaps/course-data";
import { TRAIN_COLORS } from "@/features/journey/train-colors";

export interface DepotCourse {
  id: string;
  title: string;
  status: CourseStatus;
  percent: number | null;
  doneCount: number;
  totalCount: number;
  colorIndex: number;
}

export interface DepotSlot {
  course: DepotCourse;
  index: number;
  trackX: number;
  trainZ: number;
  ratio: number;
  percent: number;
  litWindows: number;
  pillarHeight: number;
  headlampGlow: number;
  isComplete: boolean;
  colors: (typeof TRAIN_COLORS)[number];
}

export const DEPOT_TRACK_GAP = 4.2;
export const DEPOT_TRACK_LENGTH = 15;
export const DEPOT_MAX_WINDOWS = 4;
export const DEPOT_MAX_PILLAR_HEIGHT = 3.2;

export function progressRatio(course: Pick<DepotCourse, "percent" | "doneCount" | "totalCount">): number {
  if (typeof course.percent === "number" && Number.isFinite(course.percent)) {
    return Math.min(1, Math.max(0, course.percent / 100));
  }
  if (course.totalCount > 0) {
    return Math.min(1, Math.max(0, course.doneCount / course.totalCount));
  }
  return 0;
}

export function litWindowCount(ratio: number): number {
  if (ratio <= 0) return 0;
  if (ratio >= 1) return DEPOT_MAX_WINDOWS;
  return Math.min(DEPOT_MAX_WINDOWS, Math.max(1, Math.ceil(ratio * DEPOT_MAX_WINDOWS)));
}

/** Places enrolled roadmaps on parallel architectural depot bays with height and lamp glow tied to real progress. */
export function buildDepotSlots(courses: readonly DepotCourse[]): DepotSlot[] {
  const count = courses.length;
  if (count === 0) return [];
  const span = (count - 1) * DEPOT_TRACK_GAP;
  return courses.map((course, index) => {
    const ratio = progressRatio(course);
    const percent = Math.round(ratio * 100);
    const isComplete = course.status === "done" || (course.totalCount > 0 && course.doneCount >= course.totalCount);
    const trackX = index * DEPOT_TRACK_GAP - span / 2;
    // Slight architectural echelon offset so nose silhouettes layer cleanly in perspective.
    const trainZ = (ratio - 0.5) * 1.8;
    const color = TRAIN_COLORS[Math.abs(course.colorIndex) % TRAIN_COLORS.length]!;
    return {
      course,
      index,
      trackX,
      trainZ,
      ratio,
      percent,
      litWindows: litWindowCount(ratio),
      pillarHeight: 0.35 + ratio * DEPOT_MAX_PILLAR_HEIGHT,
      headlampGlow: isComplete ? 4.5 : 0.6 + ratio * 2.8,
      isComplete,
      colors: color,
    };
  });
}

/** Lightweight GPU availability probe that immediately releases the probe context. */
export function detectWebGLSupport(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true }) ??
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
