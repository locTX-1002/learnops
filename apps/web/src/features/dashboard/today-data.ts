import type { MessageKey } from "@/i18n";

export type DailyGoal = 1 | 2 | 3;

export const DAILY_GOAL_OPTIONS: readonly DailyGoal[] = [1, 2, 3];
export const DEFAULT_DAILY_GOAL: DailyGoal = 1;
export const FALLBACK_TIMEZONE = "Asia/Ho_Chi_Minh";

export interface TodayProgress {
  completedCount: number;
  itemsDone: number;
  homeworksSubmitted: number;
  reviewsCompleted: number;
  goalReached: boolean;
}

export interface TodayReviewTask {
  dueCount: number;
  firstCardTitle: string | null;
  doneToday: boolean;
}

export interface TodayContinueTask {
  type: "item" | "homework";
  id: string;
  title: string | null;
  roadmapId: string;
  roadmapTitle: string;
  weekPosition: number;
  doneToday: boolean;
}

export interface TodayOldErrorTask {
  id: string;
  symptom: string;
  createdAt: string;
  doneToday: boolean;
}

export interface TodayTasks {
  review: TodayReviewTask | null;
  continueLearning: TodayContinueTask | null;
  oldError: TodayOldErrorTask | null;
}

export interface TodayData {
  studyDate: string;
  timezone: string;
  dayStartUtc: string;
  dayEndUtc: string;
  dailyGoal: DailyGoal;
  progress: TodayProgress;
  tasks: TodayTasks;
}

export type TodayTaskKind = "review" | "continue" | "old_error";

export interface TodayCar {
  kind: TodayTaskKind;
  href: string;
  labelKey: MessageKey;
  title: string | null;
  count?: number;
  weekPosition?: number;
  subtitle: string | null;
  doneToday: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function isValidDailyGoal(value: unknown): value is DailyGoal {
  return value === 1 || value === 2 || value === 3;
}

export function detectBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim();
    return resolved && resolved.length > 0 && resolved.length <= 64 ? resolved : FALLBACK_TIMEZONE;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}

export function parseTodayData(raw: unknown): TodayData | null {
  if (!isRecord(raw)) return null;
  const { studyDate, timezone, dayStartUtc, dayEndUtc, dailyGoal, progress, tasks } = raw;
  if (
    !isNonEmptyString(studyDate) ||
    !isNonEmptyString(timezone) ||
    !isNonEmptyString(dayStartUtc) ||
    !isNonEmptyString(dayEndUtc) ||
    !isValidDailyGoal(dailyGoal) ||
    !isRecord(progress) ||
    !isRecord(tasks)
  ) {
    return null;
  }

  const { completedCount, itemsDone, homeworksSubmitted, reviewsCompleted, goalReached } = progress;
  if (
    !isFiniteNumber(completedCount) ||
    !isFiniteNumber(itemsDone) ||
    !isFiniteNumber(homeworksSubmitted) ||
    !isFiniteNumber(reviewsCompleted) ||
    typeof goalReached !== "boolean"
  ) {
    return null;
  }

  const review = parseReviewTask(tasks.review);
  const continueLearning = parseContinueTask(tasks.continueLearning);
  const oldError = parseOldErrorTask(tasks.oldError);
  if (review === undefined || continueLearning === undefined || oldError === undefined) {
    return null;
  }

  return {
    studyDate,
    timezone,
    dayStartUtc,
    dayEndUtc,
    dailyGoal,
    progress: { completedCount, itemsDone, homeworksSubmitted, reviewsCompleted, goalReached },
    tasks: { review, continueLearning, oldError },
  };
}

function parseReviewTask(raw: unknown): TodayReviewTask | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return undefined;
  if (!isFiniteNumber(raw.dueCount) || typeof raw.doneToday !== "boolean") return undefined;
  if (raw.firstCardTitle !== null && raw.firstCardTitle !== undefined && typeof raw.firstCardTitle !== "string") {
    return undefined;
  }
  return {
    dueCount: raw.dueCount,
    firstCardTitle: typeof raw.firstCardTitle === "string" ? raw.firstCardTitle : null,
    doneToday: raw.doneToday,
  };
}

function parseContinueTask(raw: unknown): TodayContinueTask | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return undefined;
  if (raw.type !== "item" && raw.type !== "homework") return undefined;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.roadmapId) ||
    !isNonEmptyString(raw.roadmapTitle) ||
    !isFiniteNumber(raw.weekPosition) ||
    typeof raw.doneToday !== "boolean"
  ) {
    return undefined;
  }
  if (raw.title !== null && raw.title !== undefined && typeof raw.title !== "string") {
    return undefined;
  }
  return {
    type: raw.type,
    id: raw.id,
    title: typeof raw.title === "string" ? raw.title : null,
    roadmapId: raw.roadmapId,
    roadmapTitle: raw.roadmapTitle,
    weekPosition: raw.weekPosition,
    doneToday: raw.doneToday,
  };
}

function parseOldErrorTask(raw: unknown): TodayOldErrorTask | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return undefined;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.symptom) ||
    !isNonEmptyString(raw.createdAt) ||
    typeof raw.doneToday !== "boolean"
  ) {
    return undefined;
  }
  return {
    id: raw.id,
    symptom: raw.symptom,
    createdAt: raw.createdAt,
    doneToday: raw.doneToday,
  };
}

export function buildTodayCars(data: TodayData): TodayCar[] {
  const cars: TodayCar[] = [];
  const { review, continueLearning, oldError } = data.tasks;

  if (review && review.dueCount > 0) {
    cars.push({
      kind: "review",
      href: "/review",
      labelKey: "today.carReviewLabel",
      title: null,
      count: review.dueCount,
      subtitle: review.firstCardTitle,
      doneToday: review.doneToday,
    });
  }

  if (continueLearning) {
    const isHomework = continueLearning.type === "homework";
    cars.push({
      kind: "continue",
      href: isHomework ? `/homeworks/${continueLearning.id}` : `/items/${continueLearning.id}`,
      labelKey: "today.carContinueLabel",
      title: isHomework ? null : continueLearning.title,
      weekPosition: isHomework ? continueLearning.weekPosition : undefined,
      subtitle: continueLearning.roadmapTitle,
      doneToday: continueLearning.doneToday,
    });
  }

  if (oldError) {
    cars.push({
      kind: "old_error",
      href: `/error-logs/${oldError.id}`,
      labelKey: "today.carOldErrorLabel",
      title: oldError.symptom,
      subtitle: null,
      doneToday: oldError.doneToday,
    });
  }

  return cars;
}

export function applyDailyGoal(data: TodayData, nextGoal: DailyGoal): TodayData {
  return {
    ...data,
    dailyGoal: nextGoal,
    progress: {
      ...data.progress,
      goalReached: data.progress.completedCount >= nextGoal,
    },
  };
}
