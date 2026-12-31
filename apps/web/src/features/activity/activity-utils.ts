import type { Locale } from "@/i18n";

export const ACTIVITY_DAYS = 90;

export type ActivityLevel = 0 | 1 | 2 | 3 | 4;

export interface ActivityDay {
  date: string;
  count: number;
  lessons: number;
  reviews: number;
  plays: number;
}

export interface ActivityData {
  timeZone: string;
  startDate: string;
  endDate: string;
  totalActions: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  days: ActivityDay[];
}

export interface ActivityCell extends ActivityDay {
  level: ActivityLevel;
  isPadding: boolean;
}

export interface WeekColumn {
  key: string;
  monthLabel: string;
  cells: ActivityCell[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_THRESHOLDS: readonly [number, number, number] = [1, 3, 6];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parseDay(raw: unknown): ActivityDay | null {
  if (!isRecord(raw)) return null;
  const { date, count, lessons, reviews, plays } = raw;
  if (
    typeof date !== "string" ||
    !ISO_DATE_RE.test(date) ||
    !isNonNegativeInt(count) ||
    !isNonNegativeInt(lessons) ||
    !isNonNegativeInt(reviews) ||
    !isNonNegativeInt(plays)
  ) {
    return null;
  }
  return { date, count, lessons, reviews, plays };
}

/** Strict runtime validator matching GET /bff/api/dashboard/activity?days=90&tz=... */
export function parseActivityData(raw: unknown): ActivityData | null {
  if (!isRecord(raw)) return null;
  const { timeZone, startDate, endDate, totalActions, activeDays, currentStreak, longestStreak, days } = raw;
  if (
    typeof timeZone !== "string" ||
    timeZone.length === 0 ||
    typeof startDate !== "string" ||
    !ISO_DATE_RE.test(startDate) ||
    typeof endDate !== "string" ||
    !ISO_DATE_RE.test(endDate) ||
    !isNonNegativeInt(totalActions) ||
    !isNonNegativeInt(activeDays) ||
    !isNonNegativeInt(currentStreak) ||
    !isNonNegativeInt(longestStreak) ||
    !Array.isArray(days)
  ) {
    return null;
  }
  const parsedDays: ActivityDay[] = [];
  for (const entry of days) {
    const day = parseDay(entry);
    if (!day) return null;
    parsedDays.push(day);
  }
  return {
    timeZone,
    startDate,
    endDate,
    totalActions,
    activeDays,
    currentStreak,
    longestStreak,
    days: parsedDays,
  };
}

/** Computes [q1, q2, q3] quantile cutoffs from positive counts so sparse and heavy learners both get a balanced ramp. */
export function computeThresholds(counts: readonly number[]): [number, number, number] {
  const positive = counts.filter((count) => count > 0).sort((a, b) => a - b);
  if (positive.length < 4) return [...DEFAULT_THRESHOLDS];
  const distinct = new Set(positive);
  if (distinct.size < 4) return [...DEFAULT_THRESHOLDS];

  const pick = (fraction: number) => {
    const index = Math.min(positive.length - 1, Math.max(0, Math.floor(fraction * (positive.length - 1))));
    return positive[index]!;
  };
  const q1 = pick(0.25);
  const q2 = Math.max(q1 + 1, pick(0.5));
  const q3 = Math.max(q2 + 1, pick(0.75));
  return [q1, q2, q3];
}

export function levelForActivityCount(
  count: number,
  thresholds: readonly [number, number, number] = DEFAULT_THRESHOLDS,
): ActivityLevel {
  if (count <= 0) return 0;
  if (count <= thresholds[0]) return 1;
  if (count <= thresholds[1]) return 2;
  if (count <= thresholds[2]) return 3;
  return 4;
}

function isoDayOfWeek(isoDate: string): number {
  const date = new Date(`${isoDate}T00:00:00Z`);
  // Monday = 0 .. Sunday = 6
  return (date.getUTCDay() + 6) % 7;
}

function formatMonthShort(isoDate: string, locale: Locale): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (locale === "vi") {
    return `T${date.getUTCMonth() + 1}`;
  }
  return new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date);
}

/** Formats YYYY-MM-DD into a readable localized date label without en/em dashes. */
export function formatActivityDate(isoDate: string, locale: Locale): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Builds a clean Monday-to-Sunday week-column grid for the 90-day activity heatmap. */
export function groupActivityIntoWeeks(days: readonly ActivityDay[], locale: Locale): WeekColumn[] {
  if (days.length === 0) return [];
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const thresholds = computeThresholds(sorted.map((day) => day.count));

  const flat: ActivityCell[] = [];
  const firstDow = isoDayOfWeek(sorted[0]!.date);
  for (let i = 0; i < firstDow; i++) {
    flat.push({
      date: `pad-start-${i}`,
      count: 0,
      lessons: 0,
      reviews: 0,
      plays: 0,
      level: 0,
      isPadding: true,
    });
  }

  for (const day of sorted) {
    flat.push({
      ...day,
      level: levelForActivityCount(day.count, thresholds),
      isPadding: false,
    });
  }

  const trailing = (7 - (flat.length % 7)) % 7;
  for (let i = 0; i < trailing; i++) {
    flat.push({
      date: `pad-end-${i}`,
      count: 0,
      lessons: 0,
      reviews: 0,
      plays: 0,
      level: 0,
      isPadding: true,
    });
  }

  const weeks: WeekColumn[] = [];
  let previousMonth = "";
  for (let offset = 0; offset < flat.length; offset += 7) {
    const cells = flat.slice(offset, offset + 7);
    const firstReal = cells.find((cell) => !cell.isPadding);
    const monthKey = firstReal ? firstReal.date.slice(0, 7) : "";
    let monthLabel = "";
    if (firstReal && monthKey !== previousMonth) {
      // Avoid crowding two month labels on adjacent columns unless the month actually starts in this week.
      const dayOfMonth = Number(firstReal.date.slice(8, 10));
      if (previousMonth === "" || dayOfMonth <= 7) {
        monthLabel = formatMonthShort(firstReal.date, locale);
        previousMonth = monthKey;
      }
    }
    weeks.push({
      key: firstReal?.date ?? `week-${offset}`,
      monthLabel,
      cells,
    });
  }

  return weeks;
}

export function formatActivityCellLabel(day: ActivityDay, locale: Locale): string {
  const dateText = formatActivityDate(day.date, locale);
  if (day.count === 0) {
    return locale === "en" ? `${dateText}: no activity` : `${dateText}: chưa có hoạt động`;
  }
  const parts: string[] = [];
  if (locale === "en") {
    if (day.lessons > 0) parts.push(`${day.lessons} lessons`);
    if (day.reviews > 0) parts.push(`${day.reviews} reviews`);
    if (day.plays > 0) parts.push(`${day.plays} labs`);
    const detail = parts.length > 0 ? ` (${parts.join(", ")})` : "";
    return `${dateText}: ${day.count} actions${detail}`;
  }
  if (day.lessons > 0) parts.push(`${day.lessons} bài học`);
  if (day.reviews > 0) parts.push(`${day.reviews} lượt ôn`);
  if (day.plays > 0) parts.push(`${day.plays} thực hành`);
  const detail = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `${dateText}: ${day.count} thao tác${detail}`;
}
