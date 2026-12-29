import type { StudyDayCount } from "@/features/dashboard/dashboard-data";

export const HEATMAP_DAYS = 84;

export interface HeatmapCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function levelForCount(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function toUtcDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Giờ Việt Nam đi trước UTC 7 tiếng; API chia ngày theo giờ này (BR-44). */
const VIETNAM_OFFSET_MS = 7 * 3_600_000;

/** Dựng đủ 84 ô ngày theo giờ Việt Nam, từ cũ tới mới, cho bản đồ 12 tuần × 7 ngày. */
export function buildHeatmapCells(days: readonly StudyDayCount[], todayIso?: string): HeatmapCell[] {
  const counts = new Map<string, number>();
  for (const entry of days) {
    counts.set(entry.date, (counts.get(entry.date) ?? 0) + entry.count);
  }

  const anchor = todayIso ? new Date(`${todayIso}T00:00:00Z`) : new Date(Date.now() + VIETNAM_OFFSET_MS);
  const baseMs = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
  const dayMs = 86_400_000;
  const cells: HeatmapCell[] = [];

  for (let offset = HEATMAP_DAYS - 1; offset >= 0; offset--) {
    const date = toUtcDateIso(new Date(baseMs - offset * dayMs));
    const count = counts.get(date) ?? 0;
    cells.push({ date, count, level: levelForCount(count) });
  }

  return cells;
}
