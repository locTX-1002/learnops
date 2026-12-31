import { expect, test } from "vitest";
import { LONG, weekAt, weekSpot, WIDE } from "@/features/journey/route-layout";
import { weekStates } from "@/features/roadmaps/course-data";
import type { RoadmapSummary, RoadmapTemplate } from "@/features/roadmaps/roadmap-data";

test.each([1, 2, 6, 10, 16])("khóa %i tuần: mọi tuần nằm trong luồng đèn và chỉ vào đâu ra đúng tuần đó", (count) => {
  for (let index = 0; index < count; index++) {
    const { x, y } = weekSpot(index, count);
    expect(y).toBeLessThanOrEqual(LONG - 100);
    expect(weekAt(x / WIDE, y / LONG, count)).toBe(index);
    // Giữa tên tuần, phía đối diện với tâm.
    const nameAt = index % 2 ? x - 250 : x + 250;
    expect(weekAt(nameAt / WIDE, y / LONG, count)).toBe(index);
  }
});

test("chỉ ra ngoài các tuần thì không chọn tuần nào", () => {
  expect(weekAt(0.5, 0.01, 3)).toBe(-1);
  expect(weekAt(0.5, 0.95, 3)).toBe(-1);
  expect(weekAt(0.98, weekSpot(0, 3).y / LONG, 3)).toBe(-1);
});

const template = { weeks: ["A", "B", "C"].map((name) => ({ name, items: [] })) } as unknown as RoadmapTemplate;
const roadmap = (status: string, weekPosition?: number) =>
  ({ status, nextStep: weekPosition ? { type: "item", id: "x", title: "Bài", weekPosition } : null }) as unknown as RoadmapSummary;
const statesOf = (own: RoadmapSummary | undefined) => weekStates(template, own).map(({ state }) => state);

test("tuần đã học, đang học và chưa học lấy theo bài nên học tiếp", () => {
  expect(statesOf(undefined)).toEqual(["todo", "todo", "todo"]);
  expect(statesOf(roadmap("studying", 2))).toEqual(["done", "current", "todo"]);
  expect(statesOf(roadmap("paused", 3))).toEqual(["done", "done", "current"]);
  expect(statesOf(roadmap("done"))).toEqual(["done", "done", "done"]);
});
