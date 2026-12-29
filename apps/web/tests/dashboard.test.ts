import { describe, expect, it } from "vitest";
import { applySavedItem, type DashboardData } from "@/features/dashboard/dashboard-data";
import { ropeColor, toRope } from "@/features/roadmaps/roadmap-data";
import { ropePieces, ropeShape, slotsPerWeek } from "@/features/dashboard/rope-path";

const week = (id: string, doneCount: number, totalCount: number) => ({ id, doneCount, totalCount });

describe("dây tiến độ", () => {
  it("tuần xong và tuần trống thì thẳng, tuần chưa học còn rối, tàu đứng đúng chỗ đang làm", () => {
    const { curls, train } = ropeShape([week("a", 3, 3), week("b", 1, 4), week("c", 0, 2), week("d", 0, 0)], "b", 2);
    expect(curls).toEqual([0, 0, 0.5, 1, 1, 1, 0, 0]);
    expect(train).toBe(2.5);
  });

  it("mỗi mục xong đều làm dây thẳng thêm, kể cả khi tuần có nhiều mục hơn số vòng", () => {
    const total = (done: number) => ropeShape([week("a", done, 20)], "a", 3).curls.reduce((sum, curl) => sum + curl, 0);
    for (let done = 0; done < 20; done++) expect(total(done + 1)).toBeLessThan(total(done));
    expect(total(20)).toBe(0);
  });

  it("lộ trình chưa có mục nào thì tàu đứng ở đầu, không giống đã học xong", () => {
    expect(ropeShape([week("a", 0, 0)], "a", 4)).toEqual({ curls: [0, 0, 0, 0], train: 0 });
  });

  it("học xong hết thì tàu ở cuối; chưa có tuần nào thì không vẽ gì và không chia cho 0", () => {
    expect(ropeShape([week("a", 1, 1), week("b", 1, 1)], null, 3).train).toBe(6);
    expect(ropePieces(ropeShape([], null, slotsPerWeek(0, 0)).curls, 0)).toEqual([]);
    expect(ropePieces(ropeShape([week("a", 0, 1)], "a", 2).curls, 320).join()).not.toMatch(/NaN|Infinity/);
    expect(slotsPerWeek(60, 300)).toBe(1);
  });
});

describe("applySavedItem", () => {
  const item = (id: string, status: "todo" | "done") => ({ id, title: id, status, version: 1, noteCount: 0, errorLogCount: 0 });
  const data: DashboardData = {
    errorLogsLast7Days: 0,
    roadmaps: [
      {
        id: "r1",
        title: "R",
        status: "studying",
        nextStep: null,
        percent: 33,
        doneCount: 1,
        totalCount: 3,
        currentWeek: { id: "w1", position: 1, name: null, items: [item("i1", "done"), item("i2", "todo")] },
        weeks: [
          { ...week("w1", 1, 2), position: 1, name: null, state: "current", percent: 50 },
          { ...week("w2", 0, 1), position: 2, name: null, state: "todo", percent: 0 },
        ],
      },
    ],
  };
  const saved = (id: string, status: "todo" | "done", weekPercent: number, roadmapPercent: number) => ({
    id,
    status,
    version: 2,
    weekPercent,
    roadmapPercent,
  });

  it("tích xong mục cuối: tuần thành đã xong, phần trăm lấy từ API, phiên bản mới; bỏ tích thì quay lại", () => {
    const done = applySavedItem(data, saved("i2", "done", 100, 66)).roadmaps[0]!;
    expect(done).toMatchObject({ percent: 66, doneCount: 2 });
    expect(done.weeks[0]).toMatchObject({ percent: 100, doneCount: 2, state: "done" });
    expect(done.weeks[1]).toBe(data.roadmaps[0]!.weeks[1]);
    expect(done.currentWeek!.items[1]).toMatchObject({ status: "done", version: 2 });

    const undone = applySavedItem({ ...data, roadmaps: [done] }, saved("i2", "todo", 50, 33)).roadmaps[0]!;
    expect(undone.weeks[0]).toMatchObject({ doneCount: 1, state: "current", percent: 50 });
  });

  it("đủ mục mà bài tập chưa nộp thì tuần chưa xong; đã nộp thì xong", () => {
    const withHomework = (isSubmitted: boolean) => {
      const roadmap = data.roadmaps[0]!;
      return { ...data, roadmaps: [{ ...roadmap, currentWeek: { ...roadmap.currentWeek!, homework: { id: "h1", isSubmitted } } }] };
    };
    const stateAfterLastItem = (isSubmitted: boolean) =>
      applySavedItem(withHomework(isSubmitted), saved("i2", "done", 100, 66)).roadmaps[0]!.weeks[0]!.state;
    expect(stateAfterLastItem(false)).toBe("current");
    expect(stateAfterLastItem(true)).toBe("done");
  });

  it("mục không có trên màn hình thì giữ nguyên dữ liệu", () => {
    expect(applySavedItem(data, saved("khac", "done", 100, 100)).roadmaps[0]).toBe(data.roadmaps[0]);
  });
});

describe("dữ liệu trang Lộ trình", () => {
  const roadmapWeek = (id: string, position: number, statuses: ("todo" | "in_progress" | "done")[]) => ({
    id,
    position,
    name: null,
    version: 1,
    percent: null,
    items: statuses.map((status, i) => ({
      id: `${id}${i}`,
      position: i + 1,
      title: "",
      status,
      version: 1,
      noteCount: 0,
      errorLogCount: 0,
    })),
  });

  it("tuần hiện tại là tuần đầu tiên còn mục chưa xong; tuần sau xong trước vẫn là đã xong", () => {
    const rope = toRope([
      roadmapWeek("a", 1, []),
      roadmapWeek("b", 2, ["done", "in_progress"]),
      roadmapWeek("c", 3, ["done"]),
      roadmapWeek("d", 4, ["todo"]),
    ]);
    expect(rope.currentWeekId).toBe("b");
    expect(rope.weeks.map((entry) => [entry.state, entry.doneCount])).toEqual([
      ["empty", 0],
      ["current", 1],
      ["done", 1],
      ["todo", 0],
    ]);
  });

  it("BR-50 có bài tập: nộp là qua tuần, chưa nộp thì ở lại; qua hết thì quay về tuần còn mục bỏ dở", () => {
    const withHomework = (week: ReturnType<typeof roadmapWeek>, isSubmitted: boolean) => ({
      ...week,
      homework: { id: `h-${week.id}`, isSubmitted },
    });
    const states = (weeks: Parameters<typeof toRope>[0]) => {
      const rope = toRope(weeks);
      return [rope.currentWeekId, ...rope.weeks.map((entry) => entry.state)];
    };
    expect(states([withHomework(roadmapWeek("a", 1, ["done"]), false), roadmapWeek("b", 2, ["todo"])])).toEqual(["a", "current", "todo"]);
    expect(states([withHomework(roadmapWeek("a", 1, ["todo"]), true), roadmapWeek("b", 2, ["todo"])])).toEqual(["b", "done", "current"]);
    expect(states([withHomework(roadmapWeek("a", 1, ["todo"]), true), roadmapWeek("b", 2, ["done"])])).toEqual(["a", "current", "done"]);
    expect(states([withHomework(roadmapWeek("a", 1, []), false)])).toEqual(["a", "current"]);
  });

  it("màu dây theo thứ tự tạo, không theo thứ tự hiển thị; không thấy thì lấy màu đầu", () => {
    expect(ropeColor(["03", "01", "02"], "02")).toBe(1);
    expect(ropeColor(["02", "03", "01"], "02")).toBe(1);
    expect(ropeColor(["1", "2", "3", "4", "5"], "5")).toBe(0);
    expect(ropeColor([], "x")).toBe(0);
  });
});
