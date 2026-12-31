import { describe, expect, it } from "vitest";
import { journeyColumns, journeyLayout, nearestIndex, stationAt, stationsInView } from "@/features/journey/journey-layout";

describe("đường tàu của lộ trình", () => {
  it.each([1, 3, 4, 10, 30])("%i tuần: mỗi tuần một ga cộng ga cuối, không ga nào trùng chỗ", (weeks) => {
    const { stations } = journeyLayout(weeks, 4);
    expect(stations).toHaveLength(weeks + 1);
    expect(new Set(stations.map(({ x, z }) => `${x},${z}`)).size).toBe(weeks + 1);
  });

  it("ga kế tiếp luôn cạnh ga trước, kể cả lúc xuống hàng", () => {
    const { stations } = journeyLayout(10, 4);
    for (let i = 1; i < stations.length; i++) {
      const [a, b] = [stations[i - 1]!, stations[i]!];
      // Cùng hàng thì cách 15, xuống hàng thì cách 18 và thẳng cột.
      expect([Math.abs(a.x - b.x), Math.abs(a.z - b.z)]).toEqual(i % 4 === 0 ? [0, 18] : [15, 0]);
    }
  });

  it("ray đi qua mọi ga theo thứ tự và vòng ra ngoài ở cuối hàng", () => {
    const { stations, track } = journeyLayout(10, 4);
    const places = stations.map((station) => track.indexOf(station));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);
    const edge = Math.max(...stations.map(({ x }) => x));
    expect(track[5]!.x).toBeGreaterThan(edge);
    expect(track[10]!.x).toBeLessThan(-edge);
  });

  it("camera thấy cả lộ trình ngắn, lộ trình dài thì ba hàng quanh ga đang học", () => {
    expect(stationsInView(11, 4, 2, false)).toHaveLength(11);
    expect(stationsInView(31, 4, 0, false)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(stationsInView(31, 4, 14, false)).toEqual(Array.from({ length: 12 }, (_, i) => i + 8));
    // Ga cuối: hàng cuối thiếu ga nhưng vẫn thấy đủ ba hàng.
    expect(stationsInView(31, 4, 30, false)).toEqual(Array.from({ length: 11 }, (_, i) => i + 20));
    expect(stationsInView(31, 2, 0, true)).toEqual([0, 1]);
    expect(stationsInView(31, 2, 5, true)).toEqual([4, 5, 6, 7]);
  });

  it("chỉ trúng ga nào thì ra ga đó, chỉ ra bãi cỏ thì không có ga", () => {
    const { stations } = journeyLayout(10, 4);
    stations.forEach(({ x, z }, index) => {
      expect(stationAt(stations, { x, z })).toBe(index);
      expect(stationAt(stations, { x: x + 4, z: z - 6 })).toBe(index);
      expect(stationAt(stations, { x, z: z + 5 })).toBe(index);
    });
    expect(stationAt(stations, { x: stations[0]!.x + 7.5, z: stations[0]!.z })).toBe(-1);
  });

  it("thả tàu ở đâu thì vào ga gần nhất", () => {
    expect([0, 0.14, 0.16, 0.9].map((at) => nearestIndex([0.1, 0.2, 0.6], at))).toEqual([0, 0, 1, 2]);
  });

  it("màn hẹp xếp ít cột hơn", () => {
    expect([390, 768, 1012, 1440].map((width) => journeyColumns(width, 600))).toEqual([2, 3, 4, 6]);
    // Dải ngang trên trang Lộ trình: rộng mà thấp.
    expect(journeyColumns(1265, 375)).toBe(6);
    expect(journeyColumns(768, 320)).toBe(3);
  });
});
