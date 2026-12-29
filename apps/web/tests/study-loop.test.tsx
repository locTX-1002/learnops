import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { downloadMarkdown, roadmapToMarkdown, safeFilename } from "@/features/study/export-markdown";
import {
  formatClock,
  initialFocusMeta,
  initialTimerState,
  isFocusWorkMode,
  parseStoredFocusMeta,
  parseStoredTimer,
  pauseTimer,
  recordFocusCompletion,
  remainingSeconds,
  resetTimer,
  resolveExpiredTimerOnLoad,
  startTimer,
  switchMode,
  todayVietnamDate,
  toggleFocusSound,
} from "@/features/study/focus-timer-state";
import { buildHeatmapCells, HEATMAP_DAYS, levelForCount } from "@/features/study/study-activity";
import { formatHeatmapSummary, STUDY_TEXTS } from "@/features/study/study-texts";

const STUDY_DIR = path.resolve(import.meta.dirname, "../src/features/study");

describe("bản đồ nhiệt hoạt động học 12 tuần", () => {
  it("chia đúng 5 mức màu từ 0 tới 4", () => {
    expect([0, 1, 2, 3, 4, 6, 7, 20].map(levelForCount)).toEqual([0, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("dựng đủ 84 ngày theo thứ tự thời gian và khớp số thao tác", () => {
    const cells = buildHeatmapCells(
      [
        { date: "2026-12-28", count: 5 },
        { date: "2026-12-27", count: 1 },
        { date: "2026-10-06", count: 8 },
      ],
      "2026-12-28",
    );

    expect(cells).toHaveLength(HEATMAP_DAYS);
    expect(cells[0]).toEqual({ date: "2026-10-06", count: 8, level: 4 });
    expect(cells.at(-2)).toEqual({ date: "2026-12-27", count: 1, level: 1 });
    expect(cells.at(-1)).toEqual({ date: "2026-12-28", count: 5, level: 3 });
  });

  it("ô cuối là hôm nay theo giờ Việt Nam, dù giờ UTC còn ở hôm trước", () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T18:30:00Z") });
    try {
      expect(buildHeatmapCells([{ date: "2026-12-28", count: 1 }]).at(-1)).toEqual({ date: "2026-12-28", count: 1, level: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("tạo mô tả trợ năng đầy đủ cho cả vi và en", () => {
    const sample = { currentStreakDays: 3, activeDaysLast84Days: 12, actionsLast7Days: 9 };
    expect(formatHeatmapSummary("vi", sample)).toContain("3 ngày");
    expect(formatHeatmapSummary("en", sample)).toContain("3 days");
  });
});

describe("đồng hồ tập trung", () => {
  it("định dạng mm:ss chính xác và không âm", () => {
    expect(formatClock(1500)).toBe("25:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(-10)).toBe("00:00");
  });

  it("chuyển trạng thái bắt đầu, tạm dừng, đặt lại và đổi chế độ đúng mốc thời gian", () => {
    const started = startTimer(initialTimerState("focus"), 1_000);
    expect(started.running).toBe(true);
    expect(remainingSeconds(started, 61_000)).toBe(1440);

    const paused = pauseTimer(started, 61_000);
    expect(paused.running).toBe(false);
    expect(paused.remainingSec).toBe(1440);
    expect(remainingSeconds(paused, 999_000)).toBe(1440);

    expect(remainingSeconds(started, 2_000_000)).toBe(0);
    expect(resetTimer(paused)).toEqual(initialTimerState("focus"));
    expect(switchMode("short")).toEqual(initialTimerState("short"));
    expect(switchMode("focus15")).toEqual({ mode: "focus15", remainingSec: 900, running: false, endsAtMs: null });
    expect(switchMode("focus45")).toEqual({ mode: "focus45", remainingSec: 2700, running: false, endsAtMs: null });
    expect(isFocusWorkMode("focus15")).toBe(true);
    expect(isFocusWorkMode("focus")).toBe(true);
    expect(isFocusWorkMode("focus45")).toBe(true);
    expect(isFocusWorkMode("short")).toBe(false);
    expect(isFocusWorkMode("long")).toBe(false);
  });

  it("đọc an toàn dữ liệu localStorage bị hỏng hoặc sai dạng", () => {
    expect(parseStoredTimer(null)).toBeNull();
    expect(parseStoredTimer("{not-json")).toBeNull();
    expect(parseStoredTimer(JSON.stringify({ mode: "weird", remainingSec: 10 }))).toBeNull();
    expect(parseStoredTimer(JSON.stringify({ mode: "short", remainingSec: 99999, running: false }))).toEqual({
      mode: "short",
      remainingSec: 300,
      running: false,
      endsAtMs: null,
    });
    expect(parseStoredTimer(JSON.stringify({ mode: "focus45", remainingSec: 2700, running: false }))).toEqual({
      mode: "focus45",
      remainingSec: 2700,
      running: false,
      endsAtMs: null,
    });
  });

  it("mặc định tắt âm báo, chỉ đếm phiên tập trung và sang ngày mới tự đặt lại số phiên", () => {
    const day1 = "2026-12-28";
    const day2 = "2026-12-29";
    const initial = initialFocusMeta(day1);
    expect(initial).toEqual({ date: day1, completedCount: 0, soundEnabled: false });

    const withSound = toggleFocusSound(initial);
    expect(withSound.soundEnabled).toBe(true);

    const afterWork = recordFocusCompletion(withSound, "focus15", day1);
    expect(afterWork.completedCount).toBe(1);

    const afterBreak = recordFocusCompletion(afterWork, "short", day1);
    expect(afterBreak.completedCount).toBe(1);

    const nextDay = recordFocusCompletion(afterBreak, "focus45", day2);
    expect(nextDay).toEqual({ date: day2, completedCount: 1, soundEnabled: true });

    expect(parseStoredFocusMeta("{bad", day2)).toEqual({ date: day2, completedCount: 0, soundEnabled: false });
    expect(parseStoredFocusMeta(JSON.stringify({ date: day1, completedCount: 5, soundEnabled: true }), day2)).toEqual({
      date: day2,
      completedCount: 0,
      soundEnabled: true,
    });
    expect(todayVietnamDate(Date.parse("2026-12-27T18:30:00Z"))).toBe("2026-12-28");
  });

  it("không cộng nhầm phiên kết thúc tối hôm trước vào số phiên hôm nay", () => {
    const yesterdayEndMs = Date.parse("2026-12-28T16:55:00Z"); // 23:55 ngày 28/12 giờ Việt Nam
    const morningNowMs = Date.parse("2026-12-29T01:00:00Z"); // 08:00 ngày 29/12 giờ Việt Nam
    const storedTimer = { mode: "focus" as const, remainingSec: 5, running: true, endsAtMs: yesterdayEndMs };
    const storedMeta = { date: "2026-12-28", completedCount: 2, soundEnabled: true };

    const overnight = resolveExpiredTimerOnLoad(storedTimer, storedMeta, morningNowMs);
    expect(overnight.completed).toBe(true);
    expect(overnight.state).toEqual({ mode: "focus", remainingSec: 0, running: false, endsAtMs: null });
    expect(overnight.meta).toEqual({ date: "2026-12-29", completedCount: 0, soundEnabled: true });

    const sameDayEndMs = Date.parse("2026-12-29T01:00:00Z"); // 08:00 ngày 29/12
    const sameDayNowMs = Date.parse("2026-12-29T01:05:00Z"); // 08:05 ngày 29/12
    const sameDay = resolveExpiredTimerOnLoad(
      { mode: "focus15", remainingSec: 5, running: true, endsAtMs: sameDayEndMs },
      { date: "2026-12-29", completedCount: 0, soundEnabled: false },
      sameDayNowMs,
    );
    expect(sameDay.completed).toBe(true);
    expect(sameDay.meta).toEqual({ date: "2026-12-29", completedCount: 1, soundEnabled: false });

    const sameDayBreak = resolveExpiredTimerOnLoad(
      { mode: "short", remainingSec: 5, running: true, endsAtMs: sameDayEndMs },
      { date: "2026-12-29", completedCount: 1, soundEnabled: false },
      sameDayNowMs,
    );
    expect(sameDayBreak.completed).toBe(true);
    expect(sameDayBreak.meta.completedCount).toBe(1);
  });
});

describe("xuất lộ trình ra Markdown", () => {
  it("tạo tên file an toàn tiếng Việt không dấu", () => {
    expect(safeFilename("Đường tới .NET Backend / 2026!")).toBe("duong-toi-net-backend-2026.md");
    expect(safeFilename("///")).toBe("roadmap.md");
  });

  it("xuất đúng tiêu đề, tiến độ, tuần, checklist và trạng thái bài tập", () => {
    const md = roadmapToMarkdown(
      {
        id: "r1",
        title: "Học .NET",
        structureVersion: 1,
        percent: 50,
        doneCount: 1,
        totalCount: 2,
        weeks: [
          {
            id: "w1",
            position: 1,
            name: "Nền tảng",
            version: 0,
            percent: 50,
            homework: { id: "h1", isSubmitted: false },
            items: [
              { id: "i1", position: 1, title: "Cài SDK", status: "done", version: 1, noteCount: 0, errorLogCount: 0 },
              { id: "i2", position: 2, title: "Web API", status: "todo", version: 0, noteCount: 0, errorLogCount: 0 },
            ],
          },
        ],
      },
      "vi",
    );

    expect(md).toContain("# Học .NET");
    expect(md).toContain("Tiến độ: 50% (1/2)");
    expect(md).toContain("## Tuần 1: Nền tảng");
    expect(md).toContain("- [x] Cài SDK");
    expect(md).toContain("- [ ] Web API");
    expect(md).toContain("_Bài tập: chưa nộp_");
    expect(typeof downloadMarkdown).toBe("function");
  });
});

describe("chuẩn song ngữ và CSP của tính năng học tập", () => {
  it("đủ khóa vi/en và không dùng gạch dài", () => {
    expect(Object.keys(STUDY_TEXTS.en).sort()).toEqual(Object.keys(STUDY_TEXTS.vi).sort());
    for (const value of [...Object.values(STUDY_TEXTS.vi), ...Object.values(STUDY_TEXTS.en)]) {
      expect(value).not.toBe("");
      expect(value).not.toMatch(/[–—]/);
    }
  });

  it("component mới không dùng inline style", () => {
    for (const file of ["study-heatmap.tsx", "focus-timer.tsx"]) {
      const content = readFileSync(path.join(STUDY_DIR, file), "utf8");
      expect(content, file).not.toMatch(/\bstyle=/);
    }
  });
});
