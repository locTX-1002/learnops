import { describe, expect, it } from "vitest";
import { splitAnswers, splitGoal } from "@/features/items/lesson-guide";
import { lessonPlace } from "@/features/items/use-lesson-place";
import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import { plainText } from "@/features/roadmaps/search-text";

const item = (id: string) => ({ id, title: id, status: "todo", version: 1, position: 1, noteCount: 0, errorLogCount: 0 });
const roadmap = {
  weeks: [
    { id: "w1", position: 1, items: [item("a"), item("b")] },
    { id: "w2", position: 2, items: [] },
    { id: "w3", position: 3, items: [item("c")] },
  ],
} as unknown as RoadmapDetail;

describe("splitGoal", () => {
  it("tách đoạn Xong khi, viết hoa chữ đầu và giữ nguyên phần trước, phần sau", () => {
    expect(splitGoal("Lý do.\n\n**Xong khi:** đọc được bảng.\n\n**Đọc thêm:**\n\n- [A](https://a.com)")).toEqual({
      before: "Lý do.",
      goal: "Đọc được bảng.",
      after: "**Đọc thêm:**\n\n- [A](https://a.com)",
    });
  });

  it("nhận cả bản tiếng Anh", () => {
    expect(splitGoal("Why.\n\n**Done when:** it runs.").goal).toBe("It runs.");
  });

  it("mô tả tự viết thì giữ nguyên từng ký tự", () => {
    const own = "Ghi của tôi\n\n\n\nxong khi: nào cũng được";
    expect(splitGoal(own)).toEqual({ before: own, goal: "", after: "" });
  });
});

describe("splitAnswers", () => {
  it("tách đúng danh sách đáp án, giữ câu hỏi và phần sau", () => {
    expect(splitAnswers("# Thử nhanh\n\n1. Hỏi?\n\n**Đáp án:**\n\n1. Đáp.\n\n**Video:** xem")).toEqual({
      before: "# Thử nhanh\n\n1. Hỏi?",
      answers: "1. Đáp.",
      after: "**Video:** xem",
    });
    expect(splitAnswers("Q\n\n**Answers:**\n\n1. A").answers).toBe("1. A");
  });

  it("không có đáp án thì giữ nguyên từng ký tự", () => {
    for (const own of ["A\n\n\n\nB", "A\n\n**Đáp án:**"]) expect(splitAnswers(own)).toEqual({ before: own, answers: "", after: "" });
  });
});

describe("lessonPlace", () => {
  it("cho biết tuần, bài thứ mấy và bài kế", () => {
    expect(lessonPlace(roadmap, "a")).toMatchObject({ week: 1, index: 1, count: 2, next: { id: "b" } });
  });

  it("hết tuần thì bài kế nằm ở tuần sau, bỏ qua tuần trống", () => {
    expect(lessonPlace(roadmap, "b")).toMatchObject({ week: 1, index: 2, next: { id: "c" } });
  });

  it("bài cuối tuần dẫn tới bài tập chưa nộp; bài giữa tuần và bài tập đã nộp thì không", () => {
    const withHomework = (isSubmitted: boolean) =>
      ({ weeks: roadmap.weeks.map((week, i) => (i === 0 ? { ...week, homework: { id: "h1", isSubmitted } } : week)) }) as RoadmapDetail;
    expect(lessonPlace(withHomework(false), "b")!.homeworkId).toBe("h1");
    expect(lessonPlace(withHomework(false), "a")!.homeworkId).toBeNull();
    expect(lessonPlace(withHomework(true), "b")!.homeworkId).toBeNull();
  });

  it("bài cuối thì không còn bài kế; bài không có trong lộ trình thì không đoán", () => {
    expect(lessonPlace(roadmap, "c")).toMatchObject({ week: 3, index: 1, count: 1, next: null });
    expect(lessonPlace(roadmap, "x")).toBeNull();
  });
});

describe("plainText", () => {
  it("bỏ dấu, bỏ hoa, đổi đ thành d", () => {
    expect(plainText("  Tiếng Nhật, Đường ")).toBe("tieng nhat, duong");
  });
});
