import { FIRST_DAY_WAGON, MIDNIGHTS, WAGONS } from "./slow-query-rules";

/** Hình học của bãi tàu nhìn từ trên xuống. Đơn vị là đơn vị viewBox, khung rộng 364. */
export const WIDTH = 364;
const COLUMNS = 10;
const ROWS = WAGONS / COLUMNS;
export const WAGON = { width: 24, height: 17 };
const PITCH = 29;
const LEFT = 23;
/** Lối giữa bãi, là chỗ đường tắt của index chạy qua. */
const AISLE = 30;
export const AISLE_X = LEFT + PITCH * 5 + AISLE / 2 - 2.5;
export const railY = (row: number) => 15 + row * 42;
export const YARD_HEIGHT = railY(ROWS - 1) + 34;
const [EAST, WEST] = [WIDTH - 9, 9];

export type Point = readonly [x: number, y: number];

export const columnX = (column: number) => LEFT + column * PITCH + (column > 4 ? AISLE - 5 : 0);

/** Toa xếp theo đường tàu quét: hàng chẵn đi từ trái sang, hàng lẻ đi từ phải về. */
export function wagonSpot(wagon: number) {
  const row = Math.floor(wagon / COLUMNS);
  const step = wagon % COLUMNS;
  const x = columnX(row % 2 ? COLUMNS - 1 - step : step);
  return { x, y: railY(row) + 9, center: x + WAGON.width / 2, row };
}

export interface Line {
  d: string;
  /** Vị trí và hướng của tàu ở phần đường share, từ 0 đến 1. */
  at: (share: number) => { x: number; y: number; angle: number };
  /** Tàu tới gần điểm này nhất ở phần đường nào. */
  shareNear: (point: Point) => number;
}

/** Đường gấp khúc có góc bo, chia thành các đoạn ngắn để tàu chạy đều. */
export function lineThrough(corners: readonly Point[], radius = 11): Line {
  const points: Point[] = [corners[0]!];
  const toward = ([ax, ay]: Point, [bx, by]: Point, distance: number): Point => {
    const length = Math.hypot(bx - ax, by - ay) || 1;
    return [ax + ((bx - ax) / length) * distance, ay + ((by - ay) / length) * distance];
  };
  for (let index = 1; index < corners.length - 1; index++) {
    const [before, corner, after] = [corners[index - 1]!, corners[index]!, corners[index + 1]!];
    const bend = Math.min(radius, Math.hypot(corner[0] - before[0], corner[1] - before[1]) / 2, Math.hypot(after[0] - corner[0], after[1] - corner[1]) / 2);
    const [start, end] = [toward(corner, before, bend), toward(corner, after, bend)];
    for (let step = 0; step <= 8; step++) {
      const t = step / 8;
      const blend = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t * t * c;
      points.push([blend(start[0], corner[0], end[0]), blend(start[1], corner[1], end[1])]);
    }
  }
  points.push(corners.at(-1)!);

  const walked = [0];
  for (let index = 1; index < points.length; index++) {
    walked.push(walked[index - 1]! + Math.hypot(points[index]![0] - points[index - 1]![0], points[index]![1] - points[index - 1]![1]));
  }
  const total = walked.at(-1)! || 1;

  return {
    d: `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`,
    at(share) {
      const distance = Math.max(0, Math.min(1, share)) * total;
      const next = Math.max(1, walked.findIndex((value, index) => index > 0 && value >= distance - 1e-6));
      const [[ax, ay], [bx, by]] = [points[next - 1]!, points[next]!];
      const part = (distance - walked[next - 1]!) / (walked[next]! - walked[next - 1]! || 1);
      return { x: ax + (bx - ax) * part, y: ay + (by - ay) * part, angle: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI };
    },
    shareNear([x, y]) {
      let best = { gap: Infinity, share: 0 };
      for (let index = 1; index < points.length; index++) {
        const [[ax, ay], [bx, by]] = [points[index - 1]!, points[index]!];
        const [dx, dy] = [bx - ax, by - ay];
        const part = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const gap = Math.hypot(ax + dx * part - x, ay + dy * part - y);
        if (gap < best.gap - 1e-6) best = { gap, share: (walked[index - 1]! + Math.hypot(dx, dy) * part) / total };
      }
      return best.share;
    },
  };
}

const START: Point = [15, railY(0)];

/** Đường quét: đi qua mọi toa của bảng. */
export const SCAN_LINE = lineThrough([
  START,
  ...Array.from({ length: ROWS }, (_, row): Point[] => {
    const ends: Point[] = [[WEST, railY(row)], [EAST, railY(row)]];
    if (row % 2) ends.reverse();
    if (row === 0) return ends.slice(1);
    return row === ROWS - 1 ? [ends[0]!, [EAST - 9, railY(row)]] : ends;
  }).flat(),
]);
/** Đường index: rẽ vào lối giữa rồi đi thẳng xuống. */
export const INDEX_LINE = lineThrough([START, [AISLE_X, railY(0)], [AISLE_X, railY(ROWS - 1)]]);
/** Nhánh từ lối giữa tới đúng một toa. */
export function spurTo(wagon: number) {
  const { center, y, row } = wagonSpot(wagon);
  return lineThrough([[AISLE_X, railY(row)], [center, railY(row)], [center, y + 2]], 6);
}
/** Đường index đi tiếp tới các ngày nằm giữa hai cọc. */
export function sliceLine(from: number, to: number) {
  if (to <= from) return INDEX_LINE;
  const last = wagonSpot(FIRST_DAY_WAGON + to - 1);
  return lineThrough([START, [AISLE_X, railY(0)], [AISLE_X, railY(ROWS - 1)], [last.center + 6, railY(ROWS - 1)]]);
}

/** Dải ngày phóng to nằm dưới bãi. */
export const STRIP = { left: 27, right: WIDTH - 27, top: YARD_HEIGHT + 46, height: 34 };
const DAY_WIDTH = (STRIP.right - STRIP.left) / (MIDNIGHTS.length - 1);
export const midnightX = (midnight: number) => STRIP.left + midnight * DAY_WIDTH;
export const nearestMidnight = (x: number) => Math.max(0, Math.min(MIDNIGHTS.length - 1, Math.round((x - STRIP.left) / DAY_WIDTH)));
export const STRIP_SCENE_HEIGHT = STRIP.top + STRIP.height + 50;
