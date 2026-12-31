export interface RouteWeek {
  name: string;
  state: "done" | "current" | "todo";
}

/** Khổ vẽ của luồng đèn: `WIDE` là bề ngang, `LONG` tính từ mũi tàu ra xa. */
export const WIDE = 1100;
export const LONG = 1500;
const FIRST = 150;
const LAST = 1400;
const MAX_GAP = 240;
const LEFT = 250;
const RIGHT = 850;

const gapOf = (count: number) => Math.min(MAX_GAP, (LAST - FIRST) / Math.max(1, count - 1));

/** Tâm của một tuần. Các tuần nằm so le hai bên để tên không đè nhau. */
export function weekSpot(index: number, count: number): { x: number; y: number } {
  return { x: index % 2 ? RIGHT : LEFT, y: FIRST + index * gapOf(count) };
}

/** Tuần nằm ở điểm (u, v), tính theo tỉ lệ của luồng đèn, `v` từ mũi tàu ra xa. Ngoài mọi tuần thì -1. */
export function weekAt(u: number, v: number, count: number): number {
  const gap = gapOf(count);
  const y = v * LONG;
  const index = Math.round((y - FIRST) / gap);
  if (index < 0 || index >= count || Math.abs(y - weekSpot(index, count).y) > Math.min(60, gap / 2)) return -1;
  // Tên tuần nằm từ tâm sang phía đối diện, nên chỉ vào tên cũng tính.
  const x = u * WIDE;
  const isOn = index % 2 ? x > 300 && x < RIGHT + 60 : x > LEFT - 60 && x < 800;
  return isOn ? index : -1;
}
