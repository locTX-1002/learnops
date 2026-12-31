import { describe, expect, it } from "vitest";
import {
  computeThresholds,
  formatActivityCellLabel,
  groupActivityIntoWeeks,
  levelForActivityCount,
  parseActivityData,
  type ActivityDay,
} from "@/features/activity/activity-utils";
import {
  buildDepotSlots,
  DEPOT_MAX_WINDOWS,
  DEPOT_TRACK_GAP,
  litWindowCount,
  progressRatio,
  type DepotCourse,
} from "@/features/depot/depot-layout";

function makeDay(date: string, lessons = 0, reviews = 0, plays = 0): ActivityDay {
  return { date, count: lessons + reviews + plays, lessons, reviews, plays };
}

describe("activity-utils", () => {
  it("parses valid API response and rejects malformed payloads", () => {
    const valid = {
      timeZone: "Asia/Ho_Chi_Minh",
      startDate: "2026-10-03",
      endDate: "2026-12-31",
      totalActions: 12,
      activeDays: 3,
      currentStreak: 2,
      longestStreak: 5,
      days: [makeDay("2026-12-30", 2, 1, 0), makeDay("2026-12-31", 1, 0, 1)],
    };
    expect(parseActivityData(valid)).toEqual(valid);
    expect(parseActivityData(null)).toBeNull();
    expect(parseActivityData({ ...valid, startDate: "not-a-date" })).toBeNull();
    expect(parseActivityData({ ...valid, days: [{ date: "2026-12-31", count: -1, lessons: 0, reviews: 0, plays: 0 }] })).toBeNull();
    expect(parseActivityData({ ...valid, currentStreak: "2" })).toBeNull();
  });

  it("computes quantile thresholds and maps intensity levels 0..4", () => {
    expect(computeThresholds([0, 0, 1, 2])).toEqual([1, 3, 6]);
    const heavy = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12];
    const thresholds = computeThresholds(heavy);
    expect(thresholds[0]).toBeLessThan(thresholds[1]);
    expect(thresholds[1]).toBeLessThan(thresholds[2]);
    expect(levelForActivityCount(0, thresholds)).toBe(0);
    expect(levelForActivityCount(thresholds[0], thresholds)).toBe(1);
    expect(levelForActivityCount(thresholds[1], thresholds)).toBe(2);
    expect(levelForActivityCount(thresholds[2], thresholds)).toBe(3);
    expect(levelForActivityCount(thresholds[2] + 5, thresholds)).toBe(4);
  });

  it("groups 90 days into aligned Monday-to-Sunday week columns without dropping days", () => {
    const startMs = Date.UTC(2026, 9, 3); // 2026-10-03 (Saturday)
    const days: ActivityDay[] = Array.from({ length: 90 }, (_, index) => {
      const date = new Date(startMs + index * 86_400_000).toISOString().slice(0, 10);
      return makeDay(date, index % 3 === 0 ? 2 : 0, index % 5 === 0 ? 1 : 0, 0);
    });
    const weeks = groupActivityIntoWeeks(days, "vi");
    expect(weeks.length).toBeGreaterThanOrEqual(13);
    for (const week of weeks) {
      expect(week.cells).toHaveLength(7);
    }
    const realCells = weeks.flatMap((week) => week.cells).filter((cell) => !cell.isPadding);
    expect(realCells).toHaveLength(90);
    expect(realCells[0]!.date).toBe("2026-10-03");
    expect(realCells[89]!.date).toBe("2026-12-31");
    expect(weeks.some((week) => week.monthLabel.length > 0)).toBe(true);
  });

  it("handles empty days array gracefully", () => {
    expect(groupActivityIntoWeeks([], "en")).toEqual([]);
  });

  it("formats accessible labels with breakdown and without en/em dashes", () => {
    const viIdle = formatActivityCellLabel(makeDay("2026-12-28"), "vi");
    const viActive = formatActivityCellLabel(makeDay("2026-12-29", 2, 3, 1), "vi");
    const enActive = formatActivityCellLabel(makeDay("2026-12-29", 2, 3, 1), "en");

    expect(viIdle).toContain("chưa có hoạt động");
    expect(viActive).toContain("6 thao tác");
    expect(viActive).toContain("2 bài học");
    expect(viActive).toContain("3 lượt ôn");
    expect(viActive).toContain("1 thực hành");
    expect(enActive).toContain("6 actions");
    expect(enActive).toContain("2 lessons");
    expect(enActive).toContain("3 reviews");
    expect(enActive).toContain("1 labs");
    expect(viIdle + viActive + enActive).not.toMatch(/[–—]/);
  });
});

describe("depot-layout", () => {
  const sampleCourse = (overrides: Partial<DepotCourse>): DepotCourse => ({
    id: "r1",
    title: "Fullstack .NET",
    status: "studying",
    percent: null,
    doneCount: 0,
    totalCount: 10,
    colorIndex: 0,
    ...overrides,
  });

  it("returns empty slots when user has zero enrolled roadmaps", () => {
    expect(buildDepotSlots([])).toEqual([]);
  });

  it("clamps progress ratios and maps lit windows accurately", () => {
    expect(progressRatio({ percent: 150, doneCount: 1, totalCount: 2 })).toBe(1);
    expect(progressRatio({ percent: -10, doneCount: 1, totalCount: 2 })).toBe(0);
    expect(progressRatio({ percent: null, doneCount: 3, totalCount: 6 })).toBe(0.5);
    expect(progressRatio({ percent: null, doneCount: 0, totalCount: 0 })).toBe(0);

    expect(litWindowCount(0)).toBe(0);
    expect(litWindowCount(0.1)).toBe(1);
    expect(litWindowCount(0.5)).toBe(2);
    expect(litWindowCount(0.75)).toBe(3);
    expect(litWindowCount(1)).toBe(DEPOT_MAX_WINDOWS);
  });

  it("lays out parallel depot tracks symmetrically and marks completed trains", () => {
    const slots = buildDepotSlots([
      sampleCourse({ id: "r1", title: "Fullstack .NET", percent: 0, doneCount: 0, totalCount: 20, colorIndex: 0 }),
      sampleCourse({ id: "r2", title: "DevOps", percent: 50, doneCount: 10, totalCount: 20, colorIndex: 1 }),
      sampleCourse({ id: "r3", title: "AI Engineer", status: "done", percent: 100, doneCount: 20, totalCount: 20, colorIndex: 2 }),
    ]);
    expect(slots).toHaveLength(3);
    expect(slots[0]!.trackX).toBeCloseTo(-DEPOT_TRACK_GAP);
    expect(slots[1]!.trackX).toBeCloseTo(0);
    expect(slots[2]!.trackX).toBeCloseTo(DEPOT_TRACK_GAP);
    expect(slots[0]!.litWindows).toBe(0);
    expect(slots[1]!.litWindows).toBe(2);
    expect(slots[2]!.litWindows).toBe(DEPOT_MAX_WINDOWS);
    expect(slots[2]!.isComplete).toBe(true);
    expect(slots[2]!.pillarHeight).toBeGreaterThan(slots[1]!.pillarHeight);
    expect(slots[1]!.pillarHeight).toBeGreaterThan(slots[0]!.pillarHeight);
    expect(slots[2]!.headlampGlow).toBeGreaterThan(slots[0]!.headlampGlow);
  });
});
