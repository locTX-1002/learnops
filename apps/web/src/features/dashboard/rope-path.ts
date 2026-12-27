import type { DashboardWeek } from "./dashboard-data";

export const ROPE_HEIGHT = 112;
const MIDDLE = 74;
const EDGE = 26;
const STEPS = 28;

/** Dây chia thành các nấc bằng nhau. curl từ 0 (thẳng) tới 1 (còn nguyên một vòng rối). */
export interface RopeShape {
  curls: number[];
  /** Đầu tàu, tính theo số nấc. */
  train: number;
}

export function slotsPerWeek(weekCount: number, width: number): number {
  const weeks = Math.max(1, weekCount);
  // Ít tuần thì mỗi tuần cần nhiều vòng hơn, nếu không dây chỉ còn vài nhịp cong, không ra rối.
  const wanted = Math.max(6, Math.ceil(24 / weeks));
  return Math.max(1, Math.min(wanted, Math.floor((width - 2 * EDGE) / weeks / 22)));
}

/** Việc còn lại của tuần nằm ở cuối đoạn, nên xong tới đâu dây thẳng tới đó. Tuần chưa có mục thì không có gì để gỡ. */
export function ropeShape(
  weeks: Pick<DashboardWeek, "id" | "doneCount" | "totalCount">[],
  currentWeekId: string | null,
  slots: number,
): RopeShape {
  const curls: number[] = [];
  // Chưa có mục nào thì tàu chưa đi đâu cả, dù dây không có gì để gỡ.
  const empty = weeks.every((week) => week.totalCount === 0);
  let train = empty ? 0 : weeks.length * slots;
  weeks.forEach(({ id, doneCount, totalCount }, week) => {
    const left = totalCount === 0 ? 0 : ((totalCount - doneCount) / totalCount) * slots;
    for (let slot = 0; slot < slots; slot++) {
      curls.push(Math.max(0, Math.min(1, left - (slots - 1 - slot))));
    }
    if (id === currentWeekId && totalCount > 0) train = week * slots + slots - left;
  });
  return { curls, train };
}

export function slotWidth(curls: number[], width: number): number {
  return (width - 2 * EDGE) / Math.max(1, curls.length);
}

/** Điểm trên dây tại vị trí at, tính theo số nấc. */
export function ropePoint(curls: number[], width: number, at: number): [number, number] {
  const step = slotWidth(curls, width);
  const slot = Math.min(curls.length - 1, Math.max(0, Math.floor(at)));
  const angle = 2 * Math.PI * (at - slot);
  // Mỗi vòng to nhỏ khác nhau một chút thì mới ra cuộn rối, không ra lò xo.
  const size = Math.min(26, step * 0.85) * (0.72 + 0.28 * Math.sin(slot * 2.4 + 1));
  const radius = (curls[slot] ?? 0) * size;
  return [
    EDGE + at * step - radius * 1.25 * Math.sin(angle),
    MIDDLE - radius * 1.05 * (1 - Math.cos(angle)),
  ];
}

/** Mỗi nấc thành hai đoạn, vẽ lần lượt để đoạn sau đè lên đoạn trước đúng như dây vắt qua nhau. */
export function ropePieces(curls: number[], width: number): string[] {
  const line = (from: number, to: number) => {
    let path = "";
    for (let i = 0; i <= STEPS; i++) {
      const [x, y] = ropePoint(curls, width, from + ((to - from) * i) / STEPS);
      path += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return path;
  };
  return curls.flatMap((_, slot) => [line(slot, slot + 0.5), line(slot + 0.5, slot + 1)]);
}
