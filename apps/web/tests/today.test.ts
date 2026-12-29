import { describe, expect, it } from "vitest";
import {
  applyDailyGoal,
  buildTodayCars,
  isValidDailyGoal,
  parseTodayData,
  type TodayData,
} from "@/features/dashboard/today-data";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";

const FULL_TODAY: TodayData = {
  studyDate: "2026-12-29",
  timezone: "Asia/Ho_Chi_Minh",
  dayStartUtc: "2026-12-28T21:00:00Z",
  dayEndUtc: "2026-12-29T21:00:00Z",
  dailyGoal: 2,
  progress: {
    completedCount: 1,
    itemsDone: 1,
    homeworksSubmitted: 0,
    reviewsCompleted: 0,
    goalReached: false,
  },
  tasks: {
    review: { dueCount: 4, firstCardTitle: "FK lỗi khi migrate", doneToday: false },
    continueLearning: {
      type: "item",
      id: "item-1",
      title: "Quan hệ một-nhiều",
      roadmapId: "rm-1",
      roadmapTitle: "Fullstack .NET",
      weekPosition: 2,
      doneToday: true,
    },
    oldError: {
      id: "err-1",
      symptom: "CORS blocked",
      createdAt: "2026-12-20T08:00:00Z",
      doneToday: false,
    },
  },
};

describe("isValidDailyGoal", () => {
  it("chỉ chấp nhận 1, 2, 3 và từ chối mọi giá trị khác", () => {
    expect(isValidDailyGoal(1)).toBe(true);
    expect(isValidDailyGoal(2)).toBe(true);
    expect(isValidDailyGoal(3)).toBe(true);
    for (const bad of [0, 4, -1, 1.5, NaN, "1", null, undefined, {}]) {
      expect(isValidDailyGoal(bad)).toBe(false);
    }
  });
});

describe("parseTodayData", () => {
  it("đọc được dữ liệu đủ 3 việc và dữ liệu rỗng", () => {
    expect(parseTodayData(FULL_TODAY)).toEqual(FULL_TODAY);
    const empty = {
      ...FULL_TODAY,
      dailyGoal: 1,
      progress: { completedCount: 0, itemsDone: 0, homeworksSubmitted: 0, reviewsCompleted: 0, goalReached: false },
      tasks: { review: null, continueLearning: null, oldError: null },
    };
    expect(parseTodayData(empty)).toEqual(empty);
  });

  it("từ chối phản hồi sai cấu trúc như mock wildcard { items: [] }", () => {
    expect(parseTodayData(null)).toBeNull();
    expect(parseTodayData({ displayName: "An", items: [] })).toBeNull();
    expect(parseTodayData({ ...FULL_TODAY, dailyGoal: 4 })).toBeNull();
    expect(parseTodayData({ ...FULL_TODAY, dailyGoal: 0 })).toBeNull();
    expect(parseTodayData({ ...FULL_TODAY, tasks: { review: { dueCount: "x" }, continueLearning: null, oldError: null } })).toBeNull();
  });
});

describe("buildTodayCars", () => {
  it("dựng đủ 3 toa đúng thứ tự và đường dẫn bấm một lần", () => {
    const cars = buildTodayCars(FULL_TODAY);
    expect(cars.map((c) => [c.kind, c.href, c.doneToday])).toEqual([
      ["review", "/review", false],
      ["continue", "/items/item-1", true],
      ["old_error", "/error-logs/err-1", false],
    ]);
  });

  it("ẩn từng việc khi null và đổi link bài tập sang /homeworks/:id", () => {
    expect(buildTodayCars({ ...FULL_TODAY, tasks: { ...FULL_TODAY.tasks, review: null } }).map((c) => c.kind)).toEqual([
      "continue",
      "old_error",
    ]);
    expect(buildTodayCars({ ...FULL_TODAY, tasks: { ...FULL_TODAY.tasks, continueLearning: null } }).map((c) => c.kind)).toEqual([
      "review",
      "old_error",
    ]);
    expect(buildTodayCars({ ...FULL_TODAY, tasks: { ...FULL_TODAY.tasks, oldError: null } }).map((c) => c.kind)).toEqual([
      "review",
      "continue",
    ]);
    expect(buildTodayCars({ ...FULL_TODAY, tasks: { review: null, continueLearning: null, oldError: null } })).toEqual([]);

    const homeworkCar = buildTodayCars({
      ...FULL_TODAY,
      tasks: {
        review: null,
        oldError: null,
        continueLearning: { ...FULL_TODAY.tasks.continueLearning!, type: "homework", id: "hw-1", title: null, weekPosition: 3 },
      },
    })[0]!;
    expect(homeworkCar.href).toBe("/homeworks/hw-1");
    expect(homeworkCar.weekPosition).toBe(3);
  });

  it("ẩn toa ôn thẻ khi dueCount = 0", () => {
    const cars = buildTodayCars({
      ...FULL_TODAY,
      tasks: { ...FULL_TODAY.tasks, review: { dueCount: 0, firstCardTitle: null, doneToday: false } },
    });
    expect(cars.map((c) => c.kind)).toEqual(["continue", "old_error"]);
  });
});

describe("applyDailyGoal", () => {
  it("cập nhật mục tiêu và tính lại goalReached ngay", () => {
    expect(applyDailyGoal(FULL_TODAY, 1).progress.goalReached).toBe(true);
    expect(applyDailyGoal(FULL_TODAY, 2).progress.goalReached).toBe(false);
    expect(applyDailyGoal(FULL_TODAY, 3).progress.goalReached).toBe(false);

    const twoDone: TodayData = { ...FULL_TODAY, progress: { ...FULL_TODAY.progress, completedCount: 2, goalReached: true } };
    expect(applyDailyGoal(twoDone, 2).progress.goalReached).toBe(true);
    expect(applyDailyGoal(twoDone, 3).progress.goalReached).toBe(false);
  });
});

describe("detectBrowserTimeZone", () => {
  it("trả về chuỗi múi giờ không rỗng", () => {
    const tz = detectBrowserTimeZone();
    expect(typeof tz).toBe("string");
    expect(tz.length).toBeGreaterThan(0);
    expect(tz.length).toBeLessThanOrEqual(64);
  });
});
