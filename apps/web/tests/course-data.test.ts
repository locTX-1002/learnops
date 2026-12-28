import { describe, expect, it } from "vitest";
import { firstLessonNumber, lengthOf, matchesFilter, NO_FILTER, roadmapOf, studyHref } from "@/features/roadmaps/course-data";
import type { RoadmapSummary, RoadmapTemplate } from "@/features/roadmaps/roadmap-data";

const roadmap = (id: string, templateId: string | null, status: RoadmapSummary["status"]): RoadmapSummary => ({
  id, templateId, status, title: id, percent: 0, doneCount: 0, totalCount: 1, nextStep: null,
});
const lessons = (count: number) => ({ name: "Tuần", items: Array.from({ length: count }, () => ({ title: "Bài", resourceUrl: null })) });
const template: RoadmapTemplate = {
  id: "japanese", title: "Tiếng Nhật", description: "", category: "languages", level: "beginner",
  weekCount: 6, itemCount: 9, weeks: [lessons(3), lessons(2), lessons(4)],
};

describe("khóa học", () => {
  it("BR-57 học tiếp mở bài, bài tập, hoặc trang lộ trình khi không còn bài", () => {
    const step = { title: null, weekPosition: 1 };
    expect(studyHref({ id: "r", nextStep: { ...step, type: "item", id: "i" } })).toBe("/items/i");
    expect(studyHref({ id: "r", nextStep: { ...step, type: "homework", id: "h" } })).toBe("/homeworks/h");
    expect(studyHref({ id: "r", nextStep: null })).toBe("/roadmaps/r");
  });

  it("BR-56 khóa có nhiều lộ trình thì lấy bản đang học, rồi mới tới bản sửa gần nhất", () => {
    const list = [roadmap("a", "k1", "paused"), roadmap("b", "k1", "studying"), roadmap("c", "k2", "paused"), roadmap("d", "k2", "paused"), roadmap("e", null, "studying")];
    expect(roadmapOf(list, "k1")?.id).toBe("b");
    expect(roadmapOf(list, "k2")?.id).toBe("c");
    expect(roadmapOf(list, "k3")).toBeUndefined();
  });

  it("lọc: mọi ô đã chọn phải khớp, ô trống bỏ qua; mốc số tuần 6, 7, 9, 10", () => {
    expect(matchesFilter(template, NO_FILTER)).toBe(true);
    expect(matchesFilter(template, { category: "languages", level: "beginner", length: "short" })).toBe(true);
    expect(matchesFilter(template, { category: "languages", level: "advanced", length: "" })).toBe(false);
    expect(matchesFilter(template, { category: "programming", level: "", length: "" })).toBe(false);
    expect(matchesFilter(template, { category: "", level: "", length: "long" })).toBe(false);
    expect([6, 7, 9, 10].map(lengthOf)).toEqual(["short", "medium", "medium", "long"]);
  });

  it("số bài xem thử đếm liền qua các tuần", () => {
    expect([0, 1, 2].map((week) => firstLessonNumber(template, week))).toEqual([1, 4, 6]);
  });
});
