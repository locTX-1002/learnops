/** Khoảng cách giữa hai ga cạnh nhau. */
export const CELL = 15;
/** Khoảng cách giữa hai hàng ga, rộng hơn để nhãn hàng trên không che công trình hàng dưới. */
export const ROW = 18;
const TURN = 6;

export interface GroundPoint {
  x: number;
  z: number;
}

export interface JourneyLayout {
  /** Mỗi tuần một ga, cộng ga cuối. */
  stations: GroundPoint[];
  /** Các điểm đường ray đi qua, theo chiều tàu chạy. */
  track: GroundPoint[];
  rows: number;
}

/** Đường ray uốn hình chữ S: hàng đầu đi sang phải, hàng sau đi ngược lại. */
export function journeyLayout(weekCount: number, columns: number): JourneyLayout {
  const count = weekCount + 1;
  const rows = Math.ceil(count / columns);
  const place = (index: number): GroundPoint => {
    const row = Math.floor(index / columns);
    const step = index % columns;
    const column = row % 2 === 0 ? step : columns - 1 - step;
    return { x: (column - (columns - 1) / 2) * CELL, z: (row - (rows - 1) / 2) * ROW };
  };
  const stations = Array.from({ length: count }, (_, index) => place(index));
  const first = stations[0]!;
  const track: GroundPoint[] = [{ x: first.x - 11, z: first.z }];
  stations.forEach((station, index) => {
    if (index > 0 && index % columns === 0) {
      const outward = Math.floor(index / columns) % 2 === 1 ? 1 : -1;
      track.push({ x: station.x + outward * TURN, z: station.z - ROW / 2 });
    }
    track.push(station);
  });
  const last = stations[count - 1]!;
  const forward = (rows - 1) % 2 === 0 ? 1 : -1;
  track.push({ x: last.x + forward * 8, z: last.z });
  return { stations, track, rows };
}

const ROWS_IN_VIEW = 3;

/** Các ga camera nhìn tới. Màn hẹp chỉ thấy ga trước và ga sau; màn rộng thấy tối đa ba hàng quanh ga đang học. */
export function stationsInView(count: number, columns: number, current: number, isNarrow: boolean): number[] {
  const all = Array.from({ length: count }, (_, index) => index);
  if (isNarrow) {
    // Lấy trọn hàng của ga trước và ga sau: ga cùng hàng đằng nào cũng lọt vào khung nên phải có nhãn.
    const [from, to] = [current - 1, current + 1].map((index) => Math.floor(Math.min(count - 1, Math.max(0, index)) / columns));
    return all.filter((index) => Math.floor(index / columns) >= from! && Math.floor(index / columns) <= to!);
  }
  const lastRow = Math.ceil(count / columns) - 1;
  const firstShown = Math.max(0, Math.min(Math.floor(current / columns) - 1, lastRow - ROWS_IN_VIEW + 1));
  return all.filter((index) => {
    const row = Math.floor(index / columns);
    return row >= firstShown && row < firstShown + ROWS_IN_VIEW;
  });
}

/** Màn càng hẹp càng ít cột, để nhãn ga không đè lên nhau. Dải ngang thấp thì nhiều cột, để ít hàng và ga to hơn. */
export function journeyColumns(width: number, height: number): number {
  if (width >= 1000 && width > height * 2.3) return 6;
  return width < 600 ? 2 : width < 1000 ? 3 : width < 1300 ? 4 : 6;
}

/** Ga nằm dưới con trỏ, tính cả nhà ga phía sau và nhãn phía trước; -1 là không có ga nào. */
export function stationAt(stations: readonly GroundPoint[], { x, z }: GroundPoint): number {
  return stations.findIndex((station) => Math.abs(station.x - x) < 5 && z - station.z > -7 && z - station.z < 5.5);
}

/** Vị trí gần `at` nhất trong danh sách vị trí. */
export function nearestIndex(places: readonly number[], at: number): number {
  return places.reduce((best, place, index) => (Math.abs(place - at) < Math.abs(places[best]! - at) ? index : best), 0);
}
