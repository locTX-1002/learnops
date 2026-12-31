import { describe, expect, it } from "vitest";
import { SQL_OPTIMIZER_KEYS } from "@/features/play/six-games-data";
import { FIRST_DAY_WAGON, LAST_MIDNIGHT, moveId, outcomeOf, PIECES, PLACES, WAGONS, type LevelKey, type Move } from "@/features/play/slow-query-rules";
import { SLOW_QUERY_TEXTS } from "@/features/play/slow-query-texts";
import { INDEX_LINE, midnightX, nearestMidnight, railY, SCAN_LINE, sliceLine, wagonSpot } from "@/features/play/slow-query-track";

/** Mọi cách sửa mà người học đặt được ở một truy vấn, trừ câu gốc. */
function movesOf(level: LevelKey): Exclude<Move, null>[] {
  if (level === "sargable-date-range") {
    const stops = Array.from({ length: LAST_MIDNIGHT + 1 }, (_, stop) => stop);
    return stops.flatMap((from) => stops.map((to) => ({ from, to })));
  }
  return PIECES[level].flatMap((piece) => PLACES[level].map((place) => ({ piece, place })));
}

describe("Slow query rules", () => {
  it.each([
    ["add-fk-index", "index@user_id"],
    ["fix-n-plus-one-include", "items@include"],
    ["use-as-no-tracking", "no-tracking@in-query"],
    ["sargable-date-range", "2-3"],
  ] as const)("%s has exactly one right move: %s", (level, right) => {
    expect(movesOf(level).filter((move) => outcomeOf(level, move).isRight).map(moveId)).toEqual([right]);
    expect(outcomeOf(level, null).isRight).toBe(false);
  });

  it("the right move beats the original in both time and amount of work", () => {
    for (const level of SQL_OPTIMIZER_KEYS) {
      const original = outcomeOf(level, null);
      const outcomes = movesOf(level).map((move) => outcomeOf(level, move));
      const right = outcomes.find(({ isRight }) => isRight)!;
      expect(right.ms!, level).toBeLessThan(original.ms!);
      expect(right.count, level).toBeLessThan(original.count);
    }
  });

  it("an index on another column still reads the whole table", () => {
    for (const place of ["id", "created_at", "total"] as const) {
      const outcome = outcomeOf("add-fk-index", { piece: "index", place });
      expect(outcome).toMatchObject({ count: 250_000, ride: { kind: "scan" } });
    }
  });

  it("tells apart the ways a date range can go wrong", () => {
    const idOf = (from: number, to: number) => outcomeOf("sargable-date-range", { from, to }).id;
    expect([idOf(2, 3), idOf(2, 2), idOf(4, 1), idOf(3, 5), idOf(0, 2), idOf(0, 5), idOf(2, 4)]).toEqual([
      "one-day",
      "empty",
      "empty",
      "other-days",
      "other-days",
      "too-wide",
      "too-wide",
    ]);
  });

  it("explains every outcome in both languages and names every fix", () => {
    for (const texts of Object.values(SLOW_QUERY_TEXTS)) {
      for (const level of SQL_OPTIMIZER_KEYS) {
        const reached = new Set([null, ...movesOf(level)].map((move) => outcomeOf(level, move).id));
        expect(Object.keys(texts.levels[level].outcomes).sort(), level).toEqual([...reached].sort());
        for (const move of movesOf(level)) {
          if ("place" in move) expect(texts.tried[moveId(move)] ?? texts.tried[move.place], moveId(move)).toBeTruthy();
        }
      }
    }
  });
});

describe("Slow query track", () => {
  it("the full scan passes all 50 wagons in order", () => {
    const shares = Array.from({ length: WAGONS }, (_, wagon) => {
      const { center, row } = wagonSpot(wagon);
      const share = SCAN_LINE.shareNear([center, railY(row)]);
      const at = SCAN_LINE.at(share);
      expect(Math.hypot(at.x - center, at.y - railY(row)), `wagon ${wagon}`).toBeLessThan(2);
      return share;
    });
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
  });

  it("a date range stops at its last day and an empty range never leaves the shortcut", () => {
    expect(sliceLine(3, 3)).toBe(INDEX_LINE);
    const last = wagonSpot(FIRST_DAY_WAGON + 2);
    expect(Math.abs(sliceLine(2, 3).at(1).x - last.center)).toBeLessThan(10);
  });

  it("posts snap to the nearest midnight and stay on the strip", () => {
    expect(nearestMidnight(midnightX(3) + 9)).toBe(3);
    expect(nearestMidnight(-500)).toBe(0);
    expect(nearestMidnight(5000)).toBe(LAST_MIDNIGHT);
  });
});
